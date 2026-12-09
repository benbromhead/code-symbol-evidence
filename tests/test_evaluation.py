"""Tests for Pattern vs. Semantic separation, cheaper AST baseline wins, and abstention."""

from __future__ import annotations

from demo.corpus import load_input_manifest
from demo.evaluator import evaluate_case, load_gold, summarize_arm
from demo.receipts import build_receipt
from demo.runner import run_benchmark


def test_benchmark_scores_pattern_and_semantic_separately_and_ast_wins_pattern() -> None:
    result = run_benchmark(variant="ast", mode="fixture")
    assert result["run_label"] == "SYNTHETIC FIXTURE REPLAY"
    assert result["live_api_executed"] is False
    assert result["live_status"] == "live not run"

    # Lexical grep: valid slices on all 5 emitted spans, yet 0/3 pattern and 0/2 semantic answerable!
    lex = result["summary"]["lexical-grep"]
    assert lex["pattern"]["overall_pass_count"] == 0
    assert lex["semantic"]["overall_pass_count"] == 1  # abstention only
    assert lex["overall"]["valid_spans"] == 5
    assert lex["overall"]["answered_correctly"] == 0
    assert lex["overall"]["right_symbol_wrong_lines_count"] == 0
    assert lex["overall"]["total_selector_calls"] == 0

    # AST structural: 3/3 on pattern cases with ZERO selector calls; 1/3 on semantic (abstention only, 2 symbol-only misses)
    ast_sum = result["summary"]["ast-structural"]
    assert ast_sum["pattern"]["overall_pass_count"] == 3
    assert ast_sum["pattern"]["total_selector_calls"] == 0
    assert ast_sum["semantic"]["answered_correctly"] == 0
    assert ast_sum["semantic"]["right_symbol_wrong_lines_count"] == 2
    assert ast_sum["semantic"]["correct_abstentions"] == 1
    assert ast_sum["overall"]["overall_pass_count"] == 4

    # AST + selector: 3/3 pattern (loses on overhead!) + 3/3 semantic (2 cross-file exact spans + 1 abstention)
    sel_sum = result["summary"]["ast-plus-selector"]
    assert sel_sum["pattern"]["overall_pass_count"] == 3
    assert sel_sum["pattern"]["total_selector_calls"] == 3
    assert sel_sum["semantic"]["answered_correctly"] == 2
    assert sel_sum["semantic"]["correct_abstentions"] == 1
    assert sel_sum["overall"]["overall_pass_count"] == 6

    # Cheaper AST baseline explicitly recorded as winner on all 3 pattern cases + abstention case
    win_ids = {w["case_id"] for w in result["cheaper_baseline_wins"]}
    assert {
        "case-01-pattern-legacy-call",
        "case-02-pattern-ts-fetch-retries",
        "case-03-pattern-scoped-symbol",
        "case-06-semantic-absent-tax-exemption",
    }.issubset(win_ids)

    # Cross-file semantic results include exact path and span in src/billing/policy.py
    for cid in ("case-04-semantic-coupon-stacking", "case-05-semantic-settlement-floor"):
        sel_row = next(
            r for r in result["cases"] if r["case_id"] == cid and r["arm"] == "ast-plus-selector"
        )
        assert sel_row["outcome"] == "correct_evidence"
        assert sel_row["cited_path"] == "src/billing/policy.py"
        assert sel_row["valid_span"] is True
        assert sel_row["right_evidence"] is True

        ast_row = next(
            r for r in result["cases"] if r["case_id"] == cid and r["arm"] == "ast-structural"
        )
        assert ast_row["outcome"] == "wrong_evidence"
        assert ast_row["valid_span"] is True
        assert ast_row["right_evidence"] is False
        assert ast_row["found_right_symbol_only"] is True

    # Offline fixture mode never invents live token or billing measurements
    for arm_summary in result["summary"].values():
        assert arm_summary["overall"]["total_selector_tokens"] is None
        assert arm_summary["overall"]["total_measured_cost"] is None
        assert arm_summary["overall"]["tokens_per_success"] is None


def test_always_abstain_never_counts_as_recall_and_errors_are_distinct() -> None:
    manifest = load_input_manifest()
    gold = load_gold()

    rows = [
        evaluate_case(
            case_id=c.case_id,
            arm="always-abstain",
            mode="fixture",
            model=None,
            version="test",
            gold=gold[c.case_id],
            receipt=build_receipt(status="abstained"),
            answer=None,
            submitted_doc=None,
            end_to_end_ms=0.1,
        )
        for c in manifest.cases
    ]
    summary = summarize_arm(rows)["overall"]
    assert summary["answerable_recall"] == 0.0
    assert summary["answerable_coverage"] == 0.0
    assert summary["false_abstentions"] == 5
    assert summary["correct_abstentions"] == 1

    # Distinct error / ambiguous / invalid_span outcomes
    g1 = gold["case-01-pattern-legacy-call"]
    doc = manifest.files_by_path["src/billing/discount.py"]
    err = evaluate_case(
        case_id=g1.case_id,
        arm="ast-plus-selector",
        mode="live",
        model="osp-gen1",
        version=None,
        gold=g1,
        receipt=build_receipt(status="error"),
        answer=None,
        submitted_doc=None,
        end_to_end_ms=10.0,
        error_message="HTTP 503",
    )
    assert err.outcome == "error"
    assert err.valid_span is None

    amb = evaluate_case(
        case_id=g1.case_id,
        arm="ast-plus-selector",
        mode="live",
        model="osp-gen1",
        version=None,
        gold=g1,
        receipt=build_receipt(status="ambiguous"),
        answer=None,
        submitted_doc=None,
        end_to_end_ms=10.0,
    )
    assert amb.outcome == "ambiguous"

    bad = evaluate_case(
        case_id=g1.case_id,
        arm="ast-plus-selector",
        mode="fixture",
        model=None,
        version="test",
        gold=g1,
        receipt=build_receipt(
            status="answered",
            submitted_text=doc.text,
            source_id=doc.source_id,
            repo=doc.repo,
            commit=doc.commit,
            path=doc.path,
            start=0,
            end=5,
            quoted_text="WRONG",
        ),
        answer="WRONG",
        submitted_doc=doc,
        end_to_end_ms=0.1,
    )
    assert bad.outcome == "invalid_span"
    assert bad.valid_span is False
