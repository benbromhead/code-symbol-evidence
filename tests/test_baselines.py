"""Tests for deterministic lexical-grep, AST structural baselines, and candidate narrowing."""

from __future__ import annotations

from demo.baselines import narrow_candidates_via_ast, run_ast_structural, run_lexical_grep
from demo.corpus import load_input_manifest


def test_lexical_grep_hits_generated_and_comment_traps() -> None:
    manifest = load_input_manifest()
    by_id = {c.case_id: c for c in manifest.cases}

    # Hits generated string literal in discount_pb_stub.py
    m1 = run_lexical_grep(manifest, by_id["case-01-pattern-legacy-call"])
    assert m1.receipt.path == "generated/billing/discount_pb_stub.py"

    # Hits generated TS copy retries: 0
    m2 = run_lexical_grep(manifest, by_id["case-02-pattern-ts-fetch-retries"])
    assert m2.receipt.path == "generated/web/discount.gen.ts"

    # Hits generated compute_discount stub
    m3 = run_lexical_grep(manifest, by_id["case-03-pattern-scoped-symbol"])
    assert m3.receipt.path == "generated/billing/discount_pb_stub.py"

    # Abstains cleanly when pattern does not exist anywhere
    m6 = run_lexical_grep(manifest, by_id["case-06-semantic-absent-tax-exemption"])
    assert m6.receipt.status == "abstained"


def test_ast_structural_skips_generated_and_comments_in_python_and_typescript() -> None:
    manifest = load_input_manifest()
    by_id = {c.case_id: c for c in manifest.cases}

    # Python AST Call skips generated string literal and analytics comment
    m1 = run_ast_structural(manifest, by_id["case-01-pattern-legacy-call"])
    assert m1.receipt.path == "src/billing/discount.py"
    assert m1.receipt.quoted_text == "legacy_charge(net_cents, currency=currency)"
    assert (m1.receipt.line_start, m1.receipt.line_end) == (46, 46)

    # TypeScript structural matcher skips @generated copy and // comment
    m2 = run_ast_structural(manifest, by_id["case-02-pattern-ts-fetch-retries"])
    assert m2.receipt.path == "web/checkout/discount.ts"
    assert m2.receipt.quoted_text == "fetchQuote(cartId, { retries: 2 })"
    assert (m2.receipt.line_start, m2.receipt.line_end) == (20, 20)

    # Scoped Python AST FunctionDef resolves billing compute_discount (not analytics/generated)
    m3 = run_ast_structural(manifest, by_id["case-03-pattern-scoped-symbol"])
    assert m3.receipt.path == "src/billing/discount.py"
    assert m3.receipt.start == 490
    assert m3.receipt.end == 615
    assert 'tier: str = "standard"' in (m3.receipt.quoted_text or "")


def test_ast_candidate_narrowing_resolves_local_relative_imports() -> None:
    manifest = load_input_manifest()
    by_id = {c.case_id: c for c in manifest.cases}

    candidates, digest, ast_match = narrow_candidates_via_ast(
        manifest, by_id["case-04-semantic-coupon-stacking"]
    )
    assert ast_match.matched_file is not None
    assert ast_match.matched_file.path == "src/billing/discount.py"
    assert [d.path for d in candidates] == [
        "src/billing/discount.py",
        "src/billing/policy.py",
    ]
    assert len(digest) == 64

    ts_candidates, _, _ = narrow_candidates_via_ast(
        manifest, by_id["case-02-pattern-ts-fetch-retries"]
    )
    assert [d.path for d in ts_candidates] == ["web/checkout/discount.ts"]
