"""Benchmark runner for code-symbol-evidence (offline fixture replay and opt-in live mode)."""

from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .baselines import narrow_candidates_via_ast, run_ast_structural, run_lexical_grep
from .corpus import ARMS, InputManifest, RepoFile, default_fixtures_dir, load_input_manifest
from .evaluator import (
    CaseMetricRow,
    compute_cheaper_baseline_wins,
    evaluate_case,
    load_gold,
    summarize_arm,
)
from .live_client import (
    DEFAULT_EFFORT,
    DEFAULT_MAX_CALLS,
    DEFAULT_MODEL,
    LaniusClient,
    LiveApiError,
    load_live_config,
)
from .receipts import EvidenceReceipt, build_receipt

SUPPORTED_VARIANTS = ("ast",)


def _load_selector_replay(fixtures_dir: Path) -> dict[str, Any]:
    return json.loads((fixtures_dir / "selector_replay.json").read_text(encoding="utf-8"))


def _execute_selector_fixture_replay(
    *,
    case_id: str,
    candidates: list[RepoFile],
    replay_cases: dict[str, Any],
) -> tuple[EvidenceReceipt, str | None, RepoFile | None]:
    """Execute deterministic synthetic selector replay over AST-fixed candidate files only."""
    entry = replay_cases[case_id]
    by_path = {doc.path: doc for doc in candidates}
    status = str(entry["status"])
    target_path = entry.get("path")
    doc = by_path.get(target_path) if target_path is not None else None

    if status == "answered" and doc is not None:
        receipt = build_receipt(
            status="answered",
            submitted_text=doc.text,
            source_id=doc.source_id,
            repo=doc.repo,
            commit=doc.commit,
            path=doc.path,
            start=entry.get("start"),
            end=entry.get("end"),
            quoted_text=entry.get("quoted_text"),
        )
    elif status == "answered":
        receipt = build_receipt(
            status="answered",
            path=target_path,
            start=entry.get("start"),
            end=entry.get("end"),
            quoted_text=entry.get("quoted_text"),
        )
    else:
        receipt = build_receipt(status=status)

    return receipt, entry.get("answer"), doc


def run_benchmark(
    *,
    variant: str = "ast",
    mode: str = "fixture",
    arms: tuple[str, ...] = ARMS,
    fixtures_dir: Path | None = None,
    max_calls: int = DEFAULT_MAX_CALLS,
    model: str = DEFAULT_MODEL,
    effort: str = DEFAULT_EFFORT,
) -> dict[str, Any]:
    """Run lexical-grep, ast-structural, and ast-plus-selector over the fixture repo."""
    if variant not in SUPPORTED_VARIANTS:
        raise ValueError(
            f"Unsupported variant {variant!r}; expected one of {SUPPORTED_VARIANTS}"
        )
    if mode not in ("fixture", "live"):
        raise ValueError(f"Unsupported mode {mode!r}; expected 'fixture' or 'live'")
    for arm in arms:
        if arm not in ARMS:
            raise ValueError(f"Unknown arm {arm!r}; expected subset of {ARMS}")

    base_dir = fixtures_dir if fixtures_dir is not None else default_fixtures_dir()
    # Step 1: Load ONLY unlabelled manifest & repo files before running any arm.
    manifest: InputManifest = load_input_manifest(base_dir)

    client: LaniusClient | None = None
    replay_cases: dict[str, Any] | None = None
    if mode == "live":
        config = load_live_config(max_calls=max_calls, model=model, effort=effort)
        requested_live_calls = (
            len(manifest.cases) if "ast-plus-selector" in arms else 0
        )
        if requested_live_calls > config.max_calls:
            raise LiveApiError(
                f"Requested {requested_live_calls} live selector calls "
                f"(ast-plus-selector x {len(manifest.cases)} cases), which exceeds "
                f"--max-calls={config.max_calls}. Raise --max-calls explicitly to proceed."
            )
        client = LaniusClient(config)
    else:
        replay_cases = _load_selector_replay(base_dir)["cases"]

    # Step 2: Execute all selected arms without reading gold.json.
    raw_executions: list[dict[str, Any]] = []
    for arm in arms:
        for case in manifest.cases:
            if arm == "lexical-grep":
                started = time.perf_counter()
                match = run_lexical_grep(manifest, case)
                elapsed_ms = round((time.perf_counter() - started) * 1000.0, 3)
                raw_executions.append(
                    {
                        "case_id": case.case_id,
                        "arm": arm,
                        "model": None,
                        "version": "deterministic-lexical-v1",
                        "receipt": match.receipt,
                        "answer": match.answer,
                        "submitted_doc": match.matched_file,
                        "end_to_end_ms": elapsed_ms,
                        "provider_latency_ms": None,
                        "tool_calls": 1,
                        "selector_calls": 0,
                        "files_scanned": match.files_scanned,
                        "chars_scanned": match.chars_scanned,
                        "selector_input_chars": 0,
                        "candidate_files": (),
                        "candidate_set_sha256": None,
                        "selector_tokens": None,
                        "measured_cost": None,
                        "error_message": None,
                    }
                )
            elif arm == "ast-structural":
                started = time.perf_counter()
                match = run_ast_structural(manifest, case)
                elapsed_ms = round((time.perf_counter() - started) * 1000.0, 3)
                raw_executions.append(
                    {
                        "case_id": case.case_id,
                        "arm": arm,
                        "model": None,
                        "version": "deterministic-ast-v1",
                        "receipt": match.receipt,
                        "answer": match.answer,
                        "submitted_doc": match.matched_file,
                        "end_to_end_ms": elapsed_ms,
                        "provider_latency_ms": None,
                        "tool_calls": 1,
                        "selector_calls": 0,
                        "files_scanned": match.files_scanned,
                        "chars_scanned": match.chars_scanned,
                        "selector_input_chars": 0,
                        "candidate_files": (),
                        "candidate_set_sha256": None,
                        "selector_tokens": None,
                        "measured_cost": None,
                        "error_message": None,
                    }
                )
            else:
                # ast-plus-selector: deterministic AST narrowing FIRST to fix candidates, then selector.
                started = time.perf_counter()
                candidates, candidate_sha, ast_step = narrow_candidates_via_ast(
                    manifest, case
                )
                candidate_paths = tuple(doc.path for doc in candidates)
                selector_input_chars = sum(len(doc.text) for doc in candidates)

                if mode == "fixture":
                    assert replay_cases is not None
                    receipt, answer, submitted_doc = _execute_selector_fixture_replay(
                        case_id=case.case_id,
                        candidates=candidates,
                        replay_cases=replay_cases,
                    )
                    elapsed_ms = round((time.perf_counter() - started) * 1000.0, 3)
                    raw_executions.append(
                        {
                            "case_id": case.case_id,
                            "arm": arm,
                            "model": None,
                            "version": "fixture-selector-replay-v1",
                            "receipt": receipt,
                            "answer": answer,
                            "submitted_doc": submitted_doc,
                            "end_to_end_ms": elapsed_ms,
                            "provider_latency_ms": None,
                            "tool_calls": 2,
                            "selector_calls": 1,
                            "files_scanned": ast_step.files_scanned,
                            "chars_scanned": ast_step.chars_scanned,
                            "selector_input_chars": selector_input_chars,
                            "candidate_files": candidate_paths,
                            "candidate_set_sha256": candidate_sha,
                            "selector_tokens": None,
                            "measured_cost": None,
                            "error_message": None,
                        }
                    )
                else:
                    assert client is not None
                    live_res = client.extract(case.question, candidates)
                    elapsed_ms = round((time.perf_counter() - started) * 1000.0, 3)
                    by_id = {doc.source_id: doc for doc in candidates}
                    submitted_doc = (
                        by_id.get(live_res.receipt.source_id)
                        if live_res.receipt.source_id is not None
                        else None
                    )
                    raw_executions.append(
                        {
                            "case_id": case.case_id,
                            "arm": arm,
                            "model": live_res.model,
                            "version": live_res.request_id,
                            "receipt": live_res.receipt,
                            "answer": live_res.answer,
                            "submitted_doc": submitted_doc,
                            "end_to_end_ms": elapsed_ms,
                            "provider_latency_ms": live_res.provider_latency_ms,
                            "tool_calls": 2,
                            "selector_calls": 1,
                            "files_scanned": ast_step.files_scanned,
                            "chars_scanned": ast_step.chars_scanned,
                            "selector_input_chars": selector_input_chars,
                            "candidate_files": candidate_paths,
                            "candidate_set_sha256": candidate_sha,
                            "selector_tokens": live_res.selector_tokens,
                            "measured_cost": live_res.measured_cost,
                            "evidence_receipts": live_res.evidence_receipts,
                            "evidence_docs_by_id": by_id,
                            "api_status": live_res.api_status,
                            "diagnostics_note": live_res.diagnostics_note,
                            "error_message": live_res.error_message,
                        }
                    )

    # Step 3: Load gold.json ONLY after all arms finish.
    gold_by_id = load_gold(base_dir)
    rows: list[CaseMetricRow] = []
    for item in raw_executions:
        row = evaluate_case(
            case_id=item["case_id"],
            arm=item["arm"],
            mode=mode,
            model=item["model"],
            version=item["version"],
            gold=gold_by_id[item["case_id"]],
            receipt=item["receipt"],
            answer=item["answer"],
            submitted_doc=item["submitted_doc"],
            end_to_end_ms=item["end_to_end_ms"],
            provider_latency_ms=item["provider_latency_ms"],
            tool_calls=item["tool_calls"],
            selector_calls=item["selector_calls"],
            files_scanned=item["files_scanned"],
            chars_scanned=item["chars_scanned"],
            selector_input_chars=item["selector_input_chars"],
            candidate_files=item["candidate_files"],
            candidate_set_sha256=item["candidate_set_sha256"],
            input_uncached_tokens=None,
            input_cached_tokens=None,
            output_tokens=None,
            selector_tokens=item["selector_tokens"],
            measured_cost=item["measured_cost"],
            evidence_receipts=item.get("evidence_receipts", ()),
            evidence_docs_by_id=item.get("evidence_docs_by_id"),
            api_status=item.get("api_status"),
            diagnostics_note=item.get("diagnostics_note"),
            error_message=item["error_message"],
        )
        rows.append(row)

    arm_summaries = {
        arm: summarize_arm([r for r in rows if r.arm == arm]) for arm in arms
    }
    cheaper_wins = compute_cheaper_baseline_wins(rows)

    return {
        "variant": variant,
        "fixture_id": manifest.fixture_id,
        "repo": manifest.repo,
        "commit": manifest.commit,
        "mode": mode,
        "run_label": (
            "SYNTHETIC FIXTURE REPLAY" if mode == "fixture" else "LIVE LANIUS API RUN"
        ),
        "live_api_executed": mode == "live",
        "live_status": "live executed" if mode == "live" else "live not run",
        "condition": (
            "controlled local run (deterministic lexical/AST baselines + synthetic fixture selector replay; not live model output)"
            if mode == "fixture"
            else f"controlled live run (deterministic lexical/AST baselines + Lanius /v1/extract selector model={model}, effort={effort})"
        ),
        "executed_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "text_normalization": manifest.text_normalization,
        "arms": list(arms),
        "summary": arm_summaries,
        "cheaper_baseline_wins": cheaper_wins,
        "cases": [r.to_dict() for r in rows],
    }
