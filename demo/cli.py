"""Command-line interface for code-symbol-evidence."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Sequence

from .corpus import ARMS
from .live_client import DEFAULT_EFFORT, DEFAULT_MAX_CALLS, DEFAULT_MODEL, LiveApiError
from .runner import SUPPORTED_VARIANTS, run_benchmark


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m demo",
        description=(
            "Compare lexical-grep, deterministic AST structural search, and "
            "AST candidate narrowing + exact-span selection across pattern and semantic cases."
        ),
    )
    parser.add_argument(
        "variant",
        choices=SUPPORTED_VARIANTS,
        help="Fixture variant to run (default: ast).",
    )
    parser.add_argument(
        "--mode",
        choices=("fixture", "live"),
        default="fixture",
        help="Run offline synthetic fixture replay (default) or opt-in live Lanius API.",
    )
    parser.add_argument(
        "--arms",
        nargs="+",
        choices=ARMS,
        default=list(ARMS),
        help="Subset of comparison arms to run.",
    )
    parser.add_argument(
        "--max-calls",
        type=int,
        default=DEFAULT_MAX_CALLS,
        help=f"Maximum live API calls allowed in --mode live (default: {DEFAULT_MAX_CALLS}).",
    )
    parser.add_argument(
        "--model",
        default=DEFAULT_MODEL,
        help=f"Lanius model for --mode live (default: {DEFAULT_MODEL}).",
    )
    parser.add_argument(
        "--effort",
        choices=("fast", "auto", "max"),
        default=DEFAULT_EFFORT,
        help=f"Lanius effort setting for --mode live (default: {DEFAULT_EFFORT}).",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        dest="as_json",
        help="Print full machine-readable JSON results to stdout.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Optional path to write full JSON results.",
    )
    return parser


def render_text_report(result: dict[str, Any]) -> str:
    """Render a readable comparison separating Pattern vs. Semantic scores and receipts."""
    lines: list[str] = []
    lines.append("=" * 84)
    lines.append(
        f"code-symbol-evidence | variant={result['variant']} | "
        f"mode={result['mode']} ({result['run_label']}; {result['live_status']})"
    )
    lines.append("=" * 84)
    lines.append(f"Repo:      {result['repo']} @ {result['commit'][:12]}")
    lines.append(f"Condition: {result['condition']}")
    lines.append(f"Offsets:   {result['text_normalization']}")
    lines.append("")

    header = (
        f"{'Arm':<20} {'Pattern':>8} {'Semantic':>9} {'Overall':>8} "
        f"{'ValidSpan':>10} {'SymOnly':>8} {'ToolCalls':>10} {'SelCalls':>9} {'SelChars':>9}"
    )
    lines.append("Arm Comparison Summary (Pattern vs. Semantic Scored Separately):")
    lines.append(header)
    lines.append("-" * len(header))
    for arm in result["arms"]:
        s_all = result["summary"][arm]["overall"]
        s_pat = result["summary"][arm]["pattern"]
        s_sem = result["summary"][arm]["semantic"]
        pat_str = f"{s_pat['overall_pass_count']}/{s_pat['total_cases']}"
        sem_str = f"{s_sem['overall_pass_count']}/{s_sem['total_cases']}"
        all_str = f"{s_all['overall_pass_count']}/{s_all['total_cases']}"
        span_str = f"{s_all['valid_spans']}/{s_all['emitted_spans']}"
        lines.append(
            f"{arm:<20} {pat_str:>8} {sem_str:>9} {all_str:>8} "
            f"{span_str:>10} {s_all['right_symbol_wrong_lines_count']:>8} "
            f"{s_all['total_tool_calls']:>10} {s_all['total_selector_calls']:>9} "
            f"{s_all['total_selector_input_chars']:>9}"
        )
    lines.append("")

    if result["cheaper_baseline_wins"]:
        lines.append("Cases Where Cheaper Deterministic Baseline Wins (Selector Loses on Overhead):")
        for win in result["cheaper_baseline_wins"]:
            lines.append(
                f"  - {win['case_id']} [{win['category_group']}]: "
                f"{win['winner']} wins — {win['reason']}"
            )
        lines.append("")

    lines.append("Per-Case Outcomes:")
    cases_by_id: dict[str, list[dict[str, Any]]] = {}
    for row in result["cases"]:
        cases_by_id.setdefault(row["case_id"], []).append(row)

    for case_id, arm_rows in cases_by_id.items():
        group = arm_rows[0]["category_group"]
        lines.append(f"  {case_id} [{group}]:")
        for row in arm_rows:
            loc = (
                f"{row['cited_path']}:{row['cited_lines']}"
                if row["cited_path"]
                else "no span (abstained)"
            )
            extra = " [right symbol, wrong lines]" if row["found_right_symbol_only"] else ""
            lines.append(
                f"    - {row['arm']:<18} outcome={row['outcome']:<20} "
                f"valid_span={str(row['valid_span']):<5} "
                f"right_evid={str(row['right_evidence']):<5} "
                f"sel_calls={row['selector_calls']} | {loc}{extra}"
            )
    lines.append("")

    lines.append("Sample Verified Receipts (AST Wins vs. Symbol-Only Failure vs. Cross-File Span):")
    spotlights = (
        (
            "case-01-pattern-legacy-call",
            "lexical-grep",
            "FAILURE — lexical-grep hits generated string literal (valid slice, wrong evidence)",
        ),
        (
            "case-01-pattern-legacy-call",
            "ast-structural",
            "AST WINS — deterministic Python AST answers directly with 0 selector calls",
        ),
        (
            "case-04-semantic-coupon-stacking",
            "ast-structural",
            "SYMBOL-ONLY FAILURE — AST finds right entry symbol (discount.py) but misses policy branch",
        ),
        (
            "case-04-semantic-coupon-stacking",
            "ast-plus-selector",
            "CROSS-FILE SUCCESS — AST fixes candidates, selector extracts exact lines in policy.py",
        ),
        (
            "case-06-semantic-absent-tax-exemption",
            "ast-plus-selector",
            "ABSTENTION — VAT reverse-charge does not exist in fixture repo",
        ),
    )
    for target_case, target_arm, label in spotlights:
        match = next(
            (
                r
                for r in result["cases"]
                if r["case_id"] == target_case and r["arm"] == target_arm
            ),
            None,
        )
        if match is None:
            continue
        rec = match["receipt"]
        lines.append(f"  [{label}]")
        lines.append(
            f"    case={target_case} | arm={target_arm} | outcome={match['outcome']} | "
            f"valid_span={match['valid_span']} | right_evidence={match['right_evidence']}"
        )
        if match["candidate_files"]:
            lines.append(
                f"    candidates: {list(match['candidate_files'])} "
                f"(set_sha256={match['candidate_set_sha256'][:12]}...)"
            )
        if rec["status"] == "answered":
            lines.append(
                f"    identity: {rec['repo']}@{rec['commit'][:12]} {rec['path']} "
                f"{match['cited_lines']} offsets=[{rec['start']}, {rec['end']}) "
                f"sha256={rec['submitted_text_sha256'][:16]}..."
            )
            lines.append("    quote:")
            for qline in (rec["quoted_text"] or "").splitlines()[:6]:
                lines.append(f"      | {qline}")
        else:
            lines.append(f"    identity: {result['repo']}@{result['commit'][:12]} | status={rec['status']}")

    lines.append("")
    if not result["live_api_executed"]:
        lines.append(
            "NOTE: Selector stage output is a SYNTHETIC FIXTURE REPLAY (live not run). "
            "Live selector token and cost fields remain null; do not cite fixture results as live API benchmarks."
        )
    else:
        lines.append(
            "NOTE: Live Lanius API selector run executed. Provider compute latency and billing tokens/cost "
            "are recorded separately from client end-to-end latency in JSON output."
        )
    return "\n".join(lines)


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        result = run_benchmark(
            variant=args.variant,
            mode=args.mode,
            arms=tuple(args.arms),
            max_calls=args.max_calls,
            model=args.model,
            effort=args.effort,
        )
    except (LiveApiError, ValueError, KeyError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2

    if args.output is not None:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")

    if args.as_json:
        print(json.dumps(result, indent=2))
    else:
        print(render_text_report(result))
    return 0
