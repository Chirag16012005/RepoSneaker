from __future__ import annotations

import logging
import random
import re
import time
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any

import httpx

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)

RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}


class LlmCallError(RuntimeError):
    """Sanitized, typed LLM provider failure."""

    def __init__(self, code: str, message: str, status_code: int | None = None) -> None:
        super().__init__(sanitize_error_message(message))
        self.code = code
        self.status_code = status_code


def sanitize_error_message(message: str) -> str:
    """Strip API keys, tokens, and URL query credentials from error strings."""
    cleaned = re.sub(r"([?&]key=)[^&\s\"']+", r"\1[REDACTED]", message, flags=re.IGNORECASE)
    cleaned = re.sub(
        r"(Bearer\s+)[A-Za-z0-9._\-]+", r"\1[REDACTED]", cleaned, flags=re.IGNORECASE
    )
    cleaned = re.sub(
        r"(x-(?:goog-)?api-key['\"]?\s*[:=]\s*['\"]?)[^'\"\s,}]+",
        r"\1[REDACTED]",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"AIza[0-9A-Za-z_\-]{20,}", "[REDACTED_KEY]", cleaned)
    return cleaned


@dataclass(frozen=True)
class LlmProviderConfig:
    provider: str
    model: str
    base_url: str = ""
    api_key: str = ""
    fallback_model: str = ""
    timeout_seconds: float = 45.0
    max_retries: int = 2
    max_output_tokens: int = 1536

    @property
    def is_configured(self) -> bool:
        if self.provider == "none":
            return False
        if self.provider == "ollama":
            return bool(self.model)
        return bool(self.api_key or self.base_url)


def resolve_llm_config(
    override: dict[str, Any] | None = None,
    settings: Settings | None = None,
) -> LlmProviderConfig:
    s = settings or get_settings()
    override = override or {}
    return LlmProviderConfig(
        provider=str(override.get("provider") or s.llm_provider or "none"),
        model=str(override.get("model") or s.llm_model or "gemini-2.5-flash"),
        base_url=str(override.get("base_url") or s.llm_base_url or ""),
        api_key=str(override.get("api_key") or s.llm_api_key or ""),
        fallback_model=str(override.get("fallback_model") or s.llm_fallback_model or ""),
        timeout_seconds=float(s.llm_timeout_seconds),
        max_retries=int(s.llm_max_retries),
        max_output_tokens=int(s.llm_max_output_tokens),
    )


def _compute_backoff_seconds(attempt: int, retry_after_header: str | None) -> float:
    if retry_after_header:
        try:
            parsed = float(retry_after_header.strip())
            if 0 < parsed <= 30:
                return parsed
        except ValueError:
            pass
    base = min(8.0, 0.75 * (2**attempt))
    return base + random.uniform(0.0, 0.35)


def _invoke_single_model(
    messages: list[dict[str, str]],
    cfg: LlmProviderConfig,
    model_name: str,
    temperature: float,
) -> str:
    timeout = httpx.Timeout(cfg.timeout_seconds, connect=10.0)

    if cfg.provider == "openai":
        base = (cfg.base_url or "https://api.openai.com/v1").rstrip("/")
        headers = {"Content-Type": "application/json"}
        if cfg.api_key:
            headers["Authorization"] = f"Bearer {cfg.api_key}"
        with httpx.Client(timeout=timeout) as client:
            resp = client.post(
                f"{base}/chat/completions",
                headers=headers,
                json={
                    "model": model_name,
                    "messages": messages,
                    "temperature": temperature,
                    "max_tokens": cfg.max_output_tokens,
                },
            )
            resp.raise_for_status()
            return str(resp.json()["choices"][0]["message"]["content"])

    if cfg.provider == "anthropic":
        base = (cfg.base_url or "https://api.anthropic.com/v1").rstrip("/")
        system_msg = "\n".join(m["content"] for m in messages if m["role"] == "system")
        user_msgs = [m for m in messages if m["role"] != "system"]
        with httpx.Client(timeout=timeout) as client:
            resp = client.post(
                f"{base}/messages",
                headers={
                    "x-api-key": cfg.api_key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
                json={
                    "model": model_name,
                    "max_tokens": cfg.max_output_tokens,
                    "temperature": temperature,
                    "system": system_msg,
                    "messages": user_msgs,
                },
            )
            resp.raise_for_status()
            blocks = resp.json().get("content", [])
            return "".join(b.get("text", "") for b in blocks if b.get("type") == "text")

    if cfg.provider == "google":
        base = (cfg.base_url or "https://generativelanguage.googleapis.com/v1beta").rstrip("/")
        system_msg = "\n".join(m["content"] for m in messages if m["role"] == "system")
        contents = [
            {
                "role": "model" if m["role"] == "assistant" else "user",
                "parts": [{"text": m["content"]}],
            }
            for m in messages
            if m["role"] != "system"
        ]
        body: dict[str, Any] = {
            "contents": contents,
            "generationConfig": {
                "temperature": temperature,
                "maxOutputTokens": cfg.max_output_tokens,
            },
        }
        if system_msg:
            body["systemInstruction"] = {"parts": [{"text": system_msg}]}
        # Authenticate via header — never place API keys in request URLs.
        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": cfg.api_key,
        }
        with httpx.Client(timeout=timeout) as client:
            resp = client.post(
                f"{base}/models/{model_name}:generateContent",
                headers=headers,
                json=body,
            )
            resp.raise_for_status()
            candidates = resp.json().get("candidates", [])
            parts = candidates[0]["content"]["parts"] if candidates else []
            return "".join(p.get("text", "") for p in parts)

    if cfg.provider == "ollama":
        base = (cfg.base_url or "http://127.0.0.1:11434").rstrip("/")
        with httpx.Client(timeout=timeout) as client:
            resp = client.post(
                f"{base}/api/chat",
                json={
                    "model": model_name,
                    "messages": messages,
                    "stream": False,
                    "options": {
                        "temperature": temperature,
                        "num_predict": cfg.max_output_tokens,
                    },
                },
            )
            resp.raise_for_status()
            return str(resp.json()["message"]["content"])

    raise LlmCallError("error", f"Unsupported LLM provider: {cfg.provider}")


def generate_chat_completion(
    messages: list[dict[str, str]],
    cfg: LlmProviderConfig,
    temperature: float = 0.1,
) -> str:
    """Invoke the configured LLM provider with bounded backoff retries and optional fallback model."""
    if not cfg.is_configured:
        raise LlmCallError("unconfigured", "No LLM provider is configured")

    models_to_try = [cfg.model]
    if cfg.fallback_model and cfg.fallback_model != cfg.model:
        models_to_try.append(cfg.fallback_model)

    last_error: LlmCallError | None = None
    for model_name in models_to_try:
        for attempt in range(cfg.max_retries + 1):
            started = time.perf_counter()
            try:
                text = _invoke_single_model(messages, cfg, model_name, temperature)
                logger.info(
                    "llm_completion_ok provider=%s model=%s attempt=%d duration_ms=%d",
                    cfg.provider,
                    model_name,
                    attempt + 1,
                    int((time.perf_counter() - started) * 1000),
                )
                return text
            except httpx.TimeoutException as exc:
                last_error = LlmCallError(
                    "timeout",
                    f"{cfg.provider}/{model_name} timed out after {cfg.timeout_seconds}s: {exc}",
                )
                if attempt < cfg.max_retries:
                    delay = _compute_backoff_seconds(attempt, None)
                    logger.warning(
                        "llm_retry provider=%s model=%s reason=timeout attempt=%d delay_s=%.2f",
                        cfg.provider,
                        model_name,
                        attempt + 1,
                        delay,
                    )
                    time.sleep(delay)
                    continue
            except httpx.HTTPStatusError as exc:
                status = exc.response.status_code
                code = "quota" if status == 429 else "unavailable" if status in RETRYABLE_STATUS_CODES else "error"
                last_error = LlmCallError(
                    code,
                    f"{cfg.provider}/{model_name} returned HTTP {status}",
                    status_code=status,
                )
                if status in RETRYABLE_STATUS_CODES and attempt < cfg.max_retries:
                    delay = _compute_backoff_seconds(
                        attempt, exc.response.headers.get("Retry-After")
                    )
                    logger.warning(
                        "llm_retry provider=%s model=%s status=%d attempt=%d delay_s=%.2f",
                        cfg.provider,
                        model_name,
                        status,
                        attempt + 1,
                        delay,
                    )
                    time.sleep(delay)
                    continue
                break
            except Exception as exc:
                last_error = LlmCallError(
                    "error",
                    f"{cfg.provider}/{model_name} failed: {exc}",
                )
                break

    raise last_error or LlmCallError("error", "LLM generation failed")


def stream_text_chunks(text: str, chunk_size: int = 28) -> Iterator[str]:
    """Yield clean token-sized slices for SSE streaming."""
    for i in range(0, len(text), chunk_size):
        yield text[i : i + chunk_size]
