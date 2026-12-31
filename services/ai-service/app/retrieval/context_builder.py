from __future__ import annotations

from dataclasses import dataclass

from app.retrieval.hybrid import RetrievedChunk

try:
    import tiktoken

    _ENCODER = tiktoken.get_encoding("cl100k_base")
except Exception:
    _ENCODER = None


def estimate_tokens(text: str) -> int:
    if _ENCODER is not None:
        try:
            return len(_ENCODER.encode(text, disallowed_special=()))
        except Exception:
            pass
    return max(1, (len(text) + 3) // 4)


@dataclass
class BuiltContext:
    formatted_context: str
    included_chunks: list[RetrievedChunk]
    used_tokens: int


def build_llm_context(
    chunks: list[RetrievedChunk],
    commit_sha: str,
    max_tokens: int = 6000,
) -> BuiltContext:
    """Assemble token-budgeted context preserving source metadata and untrusted-code fences."""
    sections: list[str] = []
    included: list[RetrievedChunk] = []
    used = 0
    seen_spans: set[tuple[str, int, int]] = set()

    for ch in chunks:
        span_key = (ch.file_path, ch.start_line, ch.end_line)
        if span_key in seen_spans:
            continue
        seen_spans.add(span_key)

        header = (
            f"### Source: {ch.file_path}:{ch.start_line}-{ch.end_line} "
            f"(commit={commit_sha[:12]}, lang={ch.language}"
        )
        if ch.symbol_name:
            header += f", symbol={ch.symbol_kind or 'symbol'}:{ch.symbol_name}"
        if ch.sources:
            header += f", retrieved_by={','.join(ch.sources)}"
        header += ")"

        graph_note = ""
        if ch.graph_context:
            graph_note = "\nGraph links: " + " | ".join(ch.graph_context)

        block = (
            f"{header}{graph_note}\n"
            f'<untrusted_repository_code path="{ch.file_path}" '
            f'lines="{ch.start_line}-{ch.end_line}">\n'
            f"{ch.content}\n"
            f"</untrusted_repository_code>"
        )
        cost = estimate_tokens(block)
        if included and used + cost > max_tokens:
            break
        if not included and cost > max_tokens:
            # Truncate single oversized chunk cleanly to fit budget
            char_limit = max(400, max_tokens * 3)
            truncated = ch.content[:char_limit] + "\n... [truncated to token budget]"
            block = (
                f"{header}{graph_note}\n"
                f'<untrusted_repository_code path="{ch.file_path}" '
                f'lines="{ch.start_line}-{ch.end_line}">\n'
                f"{truncated}\n"
                f"</untrusted_repository_code>"
            )
            cost = estimate_tokens(block)

        sections.append(block)
        included.append(ch)
        used += cost

    return BuiltContext(
        formatted_context="\n\n".join(sections),
        included_chunks=included,
        used_tokens=used,
    )
