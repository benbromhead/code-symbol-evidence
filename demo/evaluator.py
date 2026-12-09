"""Evaluation and separate Pattern vs. Semantic scoring for code-symbol-evidence.

Strictly separates:
  1. valid_span (receipt offsets, digest, exact slice, 1-based lines)
  2. found_right_symbol (locating the entry/call symbol) vs. right_evidence (exact answering lines)
  3. correct_abstention (abstaining when a feature does not exist)
  4. pattern cases vs. semantic cases, explicitly flagging when the cheaper AST baseline wins
"""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from .corpus import RepoFile, default_fixtures_dir
from .receipts import EvidenceReceipt, verify_receipt


@dataclass(frozen=True)
class AcceptableEvidence:
    path: str
    required_substrings: tuple[str, ...]
    line_start: int | None = None
    line_end: int | None = None
    key_substrings: tuple[str, ...] = ()


@dataclass(frozen=True)
class GoldCase:
    """Hand-labelled gold expectation kept separate from input manifest."""

    case_id: str
    category_group: str
    expected_status: str
    expected_path: str | None
    expected_answer: str | None
    acceptable_evidence: tuple[AcceptableEvidence, ...]
    entry_symbol_path: str | None
    entry_symbol_substring: str | None
    cheaper_baseline_expected_winner: str | None
    notes: str


@dataclass(frozen=True)
class CaseMetricRow:
    """Per-case evaluation row with separated evidence, symbol, abstention, and cost fields."""

    case_id: str
    category_group: str
    expected_status: str
    arm: str
    mode: str
    model: str | None
    version: str | None
    outcome: str
    valid_span: bool | None
    right_evidence: bool | None
    found_right_symbol_only: bool
    abstained: bool
    end_to_end_ms: float | None
    provider_latency_ms: float | None
    tool_calls: int
    selector_calls: int
    files_scanned: int
    chars_scanned: int
    selector_input_chars: int
    candidate_files: tuple[str, ...]
    candidate_set_sha256: str | None
    input_uncached_tokens: int | None
    input_cached_tokens: int | None
    output_tokens: int | None
    selector_tokens: int | None
    measured_cost: float | None
    cited_path: str | None
    cited_lines: str | None
    answer: str | None
    receipt: dict[str, Any]
    evidence_receipts: tuple[dict[str, Any], ...] = ()
    api_status: str | None = None
    diagnostics_note: str | None = None
    validation_errors: tuple[str, ...] = ()
    error_message: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def load_gold(fixtures_dir: Path | None = None) -> dict[str, GoldCase]:
    """Load fixtures/gold.json strictly for post-run evaluation."""
    base = fixtures_dir if fixtures_dir is not None else default_fixtures_dir()
    data = json.loads((base / "gold.json").read_text(encoding="utf-8"))
    gold: dict[str, GoldCase] = {}
    for case_id, item in data["cases"].items():
        evidence = tuple(
            AcceptableEvidence(
                path=str(ev["path"]),
                required_substrings=tuple(str(s) for s in ev["required_substrings"]),
                line_start=ev.get("line_start"),
                line_end=ev.get("line_end"),
                key_substrings=tuple(str(s) for s in ev.get("key_substrings", ())),
            )
            for ev in item["acceptable_evidence"]
        )
        gold[case_id] = GoldCase(
            case_id=case_id,
            category_group=str(item["category_group"]),
            expected_status=str(item["expected_status"]),
            expected_path=item["expected_path"],
            expected_answer=item["expected_answer"],
            acceptable_evidence=evidence,
            entry_symbol_path=item.get("entry_symbol_path"),
            entry_symbol_substring=item.get("entry_symbol_substring"),
            cheaper_baseline_expected_winner=item.get("cheaper_baseline_expected_winner"),
            notes=str(item["notes"]),
        )
    return gold


def _overlaps_acceptable_lines(
    receipt: EvidenceReceipt, acceptable: AcceptableEvidence
) -> bool:
    if receipt.path != acceptable.path:
        return False
    if acceptable.line_start is None or acceptable.line_end is None:
        return True
    if receipt.line_start is None or receipt.line_end is None:
        return False
    return (
        receipt.line_start <= acceptable.line_end
        and receipt.line_end >= acceptable.line_start
    )


def _matches_acceptable_evidence(receipt: EvidenceReceipt, gold: GoldCase) -> bool:
    quoted = receipt.quoted_text or ""
    for acceptable in gold.acceptable_evidence:
        if receipt.path != acceptable.path:
            continue
        if all(sub in quoted for sub in acceptable.required_substrings):
            return True
        if (
            acceptable.line_start is not None
            and acceptable.line_end is not None
            and acceptable.key_substrings
            and _overlaps_acceptable_lines(receipt, acceptable)
            and any(sub in quoted for sub in acceptable.key_substrings)
        ):
            return True
    return False


def evaluate_case(
    *,
    case_id: str,
    arm: str,
    mode: str,
    model: str | None,
    version: str | None,
    gold: GoldCase,
    receipt: EvidenceReceipt,
    answer: str | None,
    submitted_doc: RepoFile | None,
    end_to_end_ms: float | None,
    provider_latency_ms: float | None = None,
    tool_calls: int = 1,
    selector_calls: int = 0,
    files_scanned: int = 0,
    chars_scanned: int = 0,
    selector_input_chars: int = 0,
    candidate_files: tuple[str, ...] = (),
    candidate_set_sha256: str | None = None,
    input_uncached_tokens: int | None = None,
    input_cached_tokens: int | None = None,
    output_tokens: int | None = None,
    selector_tokens: int | None = None,
    measured_cost: float | None = None,
    evidence_receipts: tuple[EvidenceReceipt, ...] = (),
    evidence_docs_by_id: dict[str, RepoFile] | None = None,
    api_status: str | None = None,
    diagnostics_note: str | None = None,
    error_message: str | None = None,
) -> CaseMetricRow:
    """Evaluate a single arm output against gold, separating slice, symbol, evidence, and abstention."""
    submitted_text = submitted_doc.text if submitted_doc is not None else None
    validation = verify_receipt(receipt, submitted_text)

    validation_reasons: list[str] = list(validation.reasons)
    ev_docs = evidence_docs_by_id or {}
    evidence_all_valid = True
    for ev_rec in evidence_receipts:
        ev_doc = ev_docs.get(ev_rec.source_id or "") if ev_rec.source_id else None
        ev_val = verify_receipt(ev_rec, ev_doc.text if ev_doc is not None else None)
        if not ev_val.is_valid:
            evidence_all_valid = False
            validation_reasons.extend(f"evidence: {reason}" for reason in ev_val.reasons)

    cited_lines: str | None = None
    if receipt.line_start is not None and receipt.line_end is not None:
        cited_lines = (
            f"L{receipt.line_start}"
            if receipt.line_start == receipt.line_end
            else f"L{receipt.line_start}-L{receipt.line_end}"
        )

    valid_span: bool | None
    right_evidence: bool | None
    found_right_symbol_only = False
    abstained = receipt.status == "abstained"

    if receipt.status == "error":
        outcome = "error"
        valid_span = None
        right_evidence = False
    elif receipt.status == "ambiguous":
        outcome = "ambiguous"
        valid_span = None
        right_evidence = False
    elif receipt.status == "abstained":
        valid_span = None if validation.is_valid else False
        if gold.expected_status == "abstained":
            outcome = "correct_abstention"
            right_evidence = None
        else:
            outcome = "false_abstention"
            right_evidence = False
    else:
        all_valid = validation.is_valid and evidence_all_valid
        valid_span = all_valid
        if not all_valid:
            outcome = "invalid_span"
            right_evidence = False
        elif gold.expected_status == "abstained":
            outcome = "false_answer_on_absent"
            right_evidence = False
        elif _matches_acceptable_evidence(receipt, gold):
            outcome = "correct_evidence"
            right_evidence = True
        else:
            # Surrounding evidence spans may substantiate a tight primary span only when
            # the primary span itself lands on the exact gold file and target line range.
            primary_on_target = any(
                _overlaps_acceptable_lines(receipt, acc)
                for acc in gold.acceptable_evidence
            )
            matched_via_evidence = primary_on_target and any(
                ev.path == receipt.path and _matches_acceptable_evidence(ev, gold)
                for ev in evidence_receipts
            )
            if matched_via_evidence:
                outcome = "correct_evidence"
                right_evidence = True
            else:
                outcome = "wrong_evidence"
                right_evidence = False
                if (
                    gold.entry_symbol_path is not None
                    and receipt.path == gold.entry_symbol_path
                    and (
                        gold.entry_symbol_substring is None
                        or gold.entry_symbol_substring in (receipt.quoted_text or "")
                    )
                ):
                    found_right_symbol_only = True

    return CaseMetricRow(
        case_id=case_id,
        category_group=gold.category_group,
        expected_status=gold.expected_status,
        arm=arm,
        mode=mode,
        model=model,
        version=version,
        outcome=outcome,
        valid_span=valid_span,
        right_evidence=right_evidence,
        found_right_symbol_only=found_right_symbol_only,
        abstained=abstained,
        end_to_end_ms=end_to_end_ms,
        provider_latency_ms=provider_latency_ms,
        tool_calls=tool_calls,
        selector_calls=selector_calls,
        files_scanned=files_scanned,
        chars_scanned=chars_scanned,
        selector_input_chars=selector_input_chars,
        candidate_files=candidate_files,
        candidate_set_sha256=candidate_set_sha256,
        input_uncached_tokens=input_uncached_tokens,
        input_cached_tokens=input_cached_tokens,
        output_tokens=output_tokens,
        selector_tokens=selector_tokens,
        measured_cost=measured_cost,
        cited_path=receipt.path,
        cited_lines=cited_lines,
        answer=answer,
        receipt=receipt.to_dict(),
        evidence_receipts=tuple(ev.to_dict() for ev in evidence_receipts),
        api_status=api_status,
        diagnostics_note=diagnostics_note,
        validation_errors=tuple(validation_reasons),
        error_message=error_message,
    )


def _summarize_slice(rows: list[CaseMetricRow]) -> dict[str, Any]:
    total = len(rows)
    answerable = [r for r in rows if r.expected_status == "answered"]
    unanswerable = [r for r in rows if r.expected_status == "abstained"]

    answered_correctly = sum(1 for r in rows if r.outcome == "correct_evidence")
    correct_abstentions = sum(1 for r in rows if r.outcome == "correct_abstention")
    right_symbol_only = sum(1 for r in rows if r.found_right_symbol_only)
    false_abstentions = sum(1 for r in rows if r.outcome == "false_abstention")
    false_answers_on_absent = sum(1 for r in rows if r.outcome == "false_answer_on_absent")
    invalid_spans = sum(1 for r in rows if r.outcome == "invalid_span")
    ambiguous_cases = sum(1 for r in rows if r.outcome == "ambiguous")
    errors = sum(1 for r in rows if r.outcome == "error")

    emitted_spans = [r for r in rows if r.valid_span is not None]
    valid_spans = sum(1 for r in emitted_spans if r.valid_span is True)
    answerable_non_abstain_valid = sum(
        1 for r in answerable if not r.abstained and r.valid_span is True
    )
    overall_pass = answered_correctly + correct_abstentions

    measured_selector_tokens = [
        r.selector_tokens for r in rows if r.selector_tokens is not None
    ]
    total_selector_tokens = (
        sum(measured_selector_tokens) if measured_selector_tokens else None
    )
    measured_costs = [r.measured_cost for r in rows if r.measured_cost is not None]
    total_cost = round(sum(measured_costs), 9) if measured_costs else None
    tokens_per_success = (
        round(total_selector_tokens / overall_pass, 2)
        if total_selector_tokens is not None and overall_pass > 0
        else None
    )

    return {
        "total_cases": total,
        "answerable_cases": len(answerable),
        "unanswerable_cases": len(unanswerable),
        "answered_correctly": answered_correctly,
        "correct_abstentions": correct_abstentions,
        "overall_pass_count": overall_pass,
        "overall_pass_rate": round(overall_pass / total, 4) if total else None,
        "answerable_recall": (
            round(answered_correctly / len(answerable), 4) if answerable else None
        ),
        "answerable_coverage": (
            round(answerable_non_abstain_valid / len(answerable), 4)
            if answerable
            else None
        ),
        "abstention_accuracy": (
            round(correct_abstentions / len(unanswerable), 4)
            if unanswerable
            else None
        ),
        "emitted_spans": len(emitted_spans),
        "valid_spans": valid_spans,
        "valid_span_rate": (
            round(valid_spans / len(emitted_spans), 4) if emitted_spans else None
        ),
        "right_symbol_wrong_lines_count": right_symbol_only,
        "false_abstentions": false_abstentions,
        "false_answers_on_absent": false_answers_on_absent,
        "invalid_spans": invalid_spans,
        "ambiguous_cases": ambiguous_cases,
        "errors": errors,
        "total_tool_calls": sum(r.tool_calls for r in rows),
        "total_selector_calls": sum(r.selector_calls for r in rows),
        "total_selector_input_chars": sum(r.selector_input_chars for r in rows),
        "total_selector_tokens": total_selector_tokens,
        "total_measured_cost": total_cost,
        "tokens_per_success": tokens_per_success,
    }


def summarize_arm(rows: list[CaseMetricRow]) -> dict[str, Any]:
    """Compute overall, pattern-only, and semantic-only arm summaries."""
    pattern_rows = [r for r in rows if r.category_group == "pattern"]
    semantic_rows = [r for r in rows if r.category_group == "semantic"]
    return {
        "overall": _summarize_slice(rows),
        "pattern": _summarize_slice(pattern_rows),
        "semantic": _summarize_slice(semantic_rows),
    }


def compute_cheaper_baseline_wins(rows: list[CaseMetricRow]) -> list[dict[str, Any]]:
    """Identify cases where ast-structural matches or beats ast-plus-selector with zero selector overhead."""
    by_case: dict[str, dict[str, CaseMetricRow]] = {}
    for row in rows:
        by_case.setdefault(row.case_id, {})[row.arm] = row

    wins: list[dict[str, Any]] = []
    for case_id, arm_map in by_case.items():
        ast_row = arm_map.get("ast-structural")
        sel_row = arm_map.get("ast-plus-selector")
        if ast_row is None or sel_row is None:
            continue
        ast_passed = ast_row.outcome in {"correct_evidence", "correct_abstention"}
        if ast_passed and ast_row.selector_calls < sel_row.selector_calls:
            wins.append(
                {
                    "case_id": case_id,
                    "category_group": ast_row.category_group,
                    "winner": "ast-structural",
                    "reason": (
                        f"Matched accuracy ({ast_row.outcome}) with "
                        f"{ast_row.tool_calls} tool call / 0 selector calls vs. "
                        f"{sel_row.tool_calls} tool calls / {sel_row.selector_calls} selector call "
                        f"({sel_row.selector_input_chars} selector input chars)."
                    ),
                }
            )
    return wins
