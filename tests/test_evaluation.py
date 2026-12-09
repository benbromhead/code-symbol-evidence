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


def test_tight_spans_pass_while_wrong_symbols_comments_and_wrong_lines_fail() -> None:
    manifest = load_input_manifest()
    gold = load_gold()

    disc_py = manifest.files_by_path["src/billing/discount.py"]
    pol_py = manifest.files_by_path["src/billing/policy.py"]
    disc_ts = manifest.files_by_path["web/checkout/discount.ts"]

    def _eval(case_id: str, doc, quote: str, start_hint: int = 0, evidence_receipts=()):
        s = doc.text.index(quote, start_hint)
        rec = build_receipt(
            status="answered",
            submitted_text=doc.text,
            source_id=doc.source_id,
            repo=doc.repo,
            commit=doc.commit,
            path=doc.path,
            start=s,
            end=s + len(quote),
            quoted_text=quote,
        )
        return evaluate_case(
            case_id=case_id,
            arm="ast-plus-selector",
            mode="live",
            model="osp-gen1",
            version="req_test",
            gold=gold[case_id],
            receipt=rec,
            answer=quote,
            submitted_doc=doc,
            end_to_end_ms=50.0,
            evidence_receipts=evidence_receipts,
            evidence_docs_by_id={doc.source_id: doc},
        )

    # Case 02: tight "2" on web/checkout/discount.ts:L20 passes; comment L10 fails
    ts_l20 = disc_ts.text.index("retries: 2") + len("retries: ")
    r2_ok = _eval("case-02-pattern-ts-fetch-retries", disc_ts, "2", start_hint=ts_l20)
    assert r2_ok.outcome == "correct_evidence"
    assert r2_ok.cited_lines == "L20"

    r2_comment = _eval("case-02-pattern-ts-fetch-retries", disc_ts, "fetchQuote(cartId, { retries: 0 })")
    assert r2_comment.outcome == "wrong_evidence"

    # Case 03: tight L15-L17 inside compute_discount passes; charge_invoice L35 fails
    r3_ok = _eval(
        "case-03-pattern-scoped-symbol",
        disc_py,
        'subtotal_cents: int,\n    *,\n    tier: str = "standard"',
    )
    assert r3_ok.outcome == "correct_evidence"
    assert r3_ok.cited_lines == "L15-L17"

    charge_pos = disc_py.text.index("def charge_invoice")
    r3_wrong_fn = _eval(
        "case-03-pattern-scoped-symbol",
        disc_py,
        'tier: str = "standard"',
        start_hint=charge_pos,
    )
    assert r3_wrong_fn.outcome == "wrong_evidence"

    # Case 04: tight L25 in policy.py passes; wrong else branch L27 fails
    r4_ok = _eval(
        "case-04-semantic-coupon-stacking",
        pol_py,
        "chosen = max(tier_discount, coupon_discount)",
    )
    assert r4_ok.outcome == "correct_evidence"
    assert r4_ok.cited_lines == "L25"

    r4_else = _eval(
        "case-04-semantic-coupon-stacking",
        pol_py,
        "chosen = tier_discount + coupon_discount",
    )
    assert r4_else.outcome == "wrong_evidence"

    # Case 05: tight L36 in policy.py passes; top-level constant L6 fails
    r5_ok = _eval(
        "case-05-semantic-settlement-floor",
        pol_py,
        "return max(net_cents, MIN_SETTLEMENT_CENTS)",
    )
    assert r5_ok.outcome == "correct_evidence"
    assert r5_ok.cited_lines == "L36"

    r5_const = _eval("case-05-semantic-settlement-floor", pol_py, "MIN_SETTLEMENT_CENTS = 50")
    assert r5_const.outcome == "wrong_evidence"

    # Case 01: wrong symbol charge_invoice (L32) MUST remain a miss EVEN IF a broad evidence span covers L32-L46
    broad_ev_text = disc_py.text[disc_py.text.index("def charge_invoice") :]
    broad_ev_start = disc_py.text.index("def charge_invoice")
    broad_ev = build_receipt(
        status="answered",
        submitted_text=disc_py.text,
        source_id=disc_py.source_id,
        repo=disc_py.repo,
        commit=disc_py.commit,
        path=disc_py.path,
        start=broad_ev_start,
        end=broad_ev_start + len(broad_ev_text),
        quoted_text=broad_ev_text,
    )
    r1_miss = _eval(
        "case-01-pattern-legacy-call",
        disc_py,
        "charge_invoice",
        evidence_receipts=(broad_ev,),
    )
    assert r1_miss.outcome == "wrong_evidence"
    assert r1_miss.right_evidence is False
