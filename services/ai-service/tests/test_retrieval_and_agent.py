from app.agents.investigator import _classify_intent, _extract_identifiers
from app.agents.llm import resolve_llm_config
from app.retrieval.context_builder import build_llm_context
from app.retrieval.hybrid import RetrievedChunk, reciprocal_rank_fusion


def test_reciprocal_rank_fusion_combines_multiple_signals() -> None:
    fused = reciprocal_rank_fusion(
        {
            "semantic": [("c1", 0.9), ("c2", 0.8)],
            "symbol": [("c2", 1.0), ("c3", 0.7)],
            "lexical": [("c2", 0.6), ("c1", 0.5)],
        }
    )
    assert fused["c2"] > fused["c1"] > fused["c3"]


def test_context_builder_respects_token_budget_and_fences_code() -> None:
    chunks = [
        RetrievedChunk(
            chunk_id="1",
            file_path="src/auth.ts",
            language="typescript",
            symbol_id="verify@1:0",
            symbol_name="verify",
            symbol_kind="function",
            start_line=1,
            end_line=10,
            content="export function verify() { return true; }\n" * 20,
            token_estimate=160,
            sources=["symbol"],
        ),
        RetrievedChunk(
            chunk_id="2",
            file_path="src/other.ts",
            language="typescript",
            symbol_id="other@1:0",
            symbol_name="other",
            symbol_kind="function",
            start_line=1,
            end_line=10,
            content="export function other() { return false; }\n" * 80,
            token_estimate=700,
            sources=["lexical"],
        ),
    ]
    built = build_llm_context(chunks, commit_sha="abcdef1234567890", max_tokens=260)
    assert len(built.included_chunks) == 1
    assert "<untrusted_repository_code" in built.formatted_context
    assert "src/auth.ts:1-10" in built.formatted_context


def test_intent_and_llm_resolution_defaults() -> None:
    assert _classify_intent("What happens if I modify verifyToken?") == "impact"
    assert _classify_intent("Explain the entire repository architecture") == "architecture"
    assert "verifyToken" in _extract_identifiers("Which functions call verifyToken?")
    cfg = resolve_llm_config({"provider": "none"})
    assert cfg.is_configured is False
