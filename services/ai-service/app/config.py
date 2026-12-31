from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Validated runtime settings for the RepoSneaker AI service."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ai_service_host: str = Field(default="127.0.0.1")
    ai_service_port: int = Field(default=8001, ge=1, le=65535)
    ai_service_env: Literal["development", "test", "production"] = Field(default="development")
    ai_log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = Field(default="INFO")
    service_name: str = Field(default="reposneaker-ai-service")
    version: str = Field(default="0.1.0")

    database_url: str = Field(default="",repr=False)
    ai_internal_token: str = Field(default="",repr=False)

    llm_provider: Literal["none", "openai", "anthropic", "google", "ollama"] = Field(default="none")
    llm_model: str = Field(default="gemini-3.5-flash-lite")
    llm_fallback_model: str = Field(default="")
    llm_base_url: str = Field(default="")
    llm_api_key: str = Field(default="",repr=False)
    llm_timeout_seconds: float = Field(default=45.0, ge=5.0, le=300.0)
    llm_max_retries: int = Field(default=2, ge=0, le=5)
    llm_max_output_tokens: int = Field(default=1536, ge=128, le=8192)

    embedding_provider: Literal["none", "openai", "google", "ollama", "sentence-transformers"] = (
        Field(default="none")
    )
    embedding_model: str = Field(default="text-embedding-004")
    embedding_base_url: str = Field(default="")
    embedding_api_key: str = Field(default="",repr=False)
    embedding_dimensions: int = Field(default=768, ge=64, le=4096)
    embedding_batch_size: int = Field(default=32, ge=1, le=256)

    reranker_provider: Literal["none", "cross-encoder", "cohere"] = Field(default="none")
    reranker_model: str = Field(default="")
    reranker_api_key: str = Field(default="",repr=False)

    max_context_tokens: int = Field(default=6000, ge=500, le=100000)
    max_agent_steps: int = Field(default=8, ge=1, le=20)

        @model_validator(mode="after")
    def validate_production(self) -> "Settings":
        if self.ai_service_env != "production":
            return self

        if not self.database_url.strip():
            raise ValueError("DATABASE_URL is required in production")

        if len(self.ai_internal_token.strip()) < 32:
            raise ValueError(
                "AI_INTERNAL_TOKEN must contain at least 32 characters"
            )

        if self.llm_provider in {"google", "openai", "anthropic"}:
            if not self.llm_api_key.strip():
                raise ValueError("LLM_API_KEY is required")

        if self.embedding_provider in {"google", "openai"}:
            if not self.embedding_api_key.strip():
                raise ValueError("EMBEDDING_API_KEY is required")

        if self.reranker_provider == "cohere":
            if not self.reranker_api_key.strip():
                raise ValueError("RERANKER_API_KEY is required")

        return self


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()
