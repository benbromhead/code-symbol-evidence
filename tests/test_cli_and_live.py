"""End-to-end CLI smoke tests and live-mode contract/guardrail tests."""

from __future__ import annotations

import json
import os
import subprocess
import sys

from demo.corpus import load_input_manifest
from demo.live_client import LaniusClient, LiveConfig, _redact_secret


def test_cli_fixture_mode_offline_smoke() -> None:
    env = {k: v for k, v in os.environ.items() if k != "LANIUS_API_KEY"}
    proc = subprocess.run(
        [sys.executable, "-m", "demo", "ast", "--mode", "fixture"],
        capture_output=True,
        text=True,
        env=env,
        check=False,
    )
    assert proc.returncode == 0
    assert "SYNTHETIC FIXTURE REPLAY" in proc.stdout
    assert "live not run" in proc.stdout
    assert "lexical-grep" in proc.stdout
    assert "ast-structural" in proc.stdout
    assert "ast-plus-selector" in proc.stdout
    assert "AST WINS" in proc.stdout


def test_cli_json_schema_has_required_metrics_and_null_unmeasured_tokens() -> None:
    proc = subprocess.run(
        [sys.executable, "-m", "demo", "ast", "--mode", "fixture", "--json"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0
    payload = json.loads(proc.stdout)
    assert payload["run_label"] == "SYNTHETIC FIXTURE REPLAY"
    assert payload["live_api_executed"] is False
    assert payload["live_status"] == "live not run"
    assert len(payload["cases"]) == 18

    required = {
        "case_id",
        "arm",
        "mode",
        "model",
        "version",
        "outcome",
        "valid_span",
        "right_evidence",
        "abstained",
        "end_to_end_ms",
        "tool_calls",
        "input_uncached_tokens",
        "input_cached_tokens",
        "output_tokens",
        "selector_tokens",
        "measured_cost",
    }
    for row in payload["cases"]:
        assert required.issubset(row.keys())
        assert row["input_uncached_tokens"] is None
        assert row["selector_tokens"] is None
        assert row["measured_cost"] is None


def test_cli_live_mode_fails_cleanly_without_key() -> None:
    env = {k: v for k, v in os.environ.items() if k != "LANIUS_API_KEY"}
    proc = subprocess.run(
        [sys.executable, "-m", "demo", "ast", "--mode", "live"],
        capture_output=True,
        text=True,
        env=env,
        check=False,
    )
    assert proc.returncode != 0
    assert "LANIUS_API_KEY" in proc.stderr
    assert proc.stdout == ""


def test_cli_live_mode_enforces_max_calls_and_never_leaks_key() -> None:
    dummy_secret = "sk-test-secret-do-not-leak-42"
    env = dict(os.environ)
    env["LANIUS_API_KEY"] = dummy_secret
    proc = subprocess.run(
        [
            sys.executable,
            "-m",
            "demo",
            "ast",
            "--mode",
            "live",
            "--max-calls",
            "2",
        ],
        capture_output=True,
        text=True,
        env=env,
        check=False,
    )
    assert proc.returncode != 0
    assert "exceeds --max-calls=2" in proc.stderr
    assert dummy_secret not in proc.stdout
    assert dummy_secret not in proc.stderr


def test_live_client_parsing_error_separation_and_secret_redaction() -> None:
    secret = "sk-never-echo-this-key"
    cfg = LiveConfig(api_key=secret, max_calls=2)
    assert secret not in repr(cfg)
    assert secret not in _redact_secret(f"HTTP 401 bad key {secret}", secret)

    manifest = load_input_manifest()
    doc = manifest.files_by_path["src/billing/policy.py"]
    quote = "    if tier == \"enterprise\" and not ALLOW_COUPON_STACKING_FOR_ENTERPRISE:"
    start = doc.text.index(quote)
    end = start + len(quote)
    client = LaniusClient(cfg)

    payload = client.build_request_payload("stacking?", [doc])
    assert payload["return_evidence"] is True

    # Verified 200 answered payload with both atomic span and surrounding evidence span
    ev_quote = (
        '    if tier == "enterprise" and not ALLOW_COUPON_STACKING_FOR_ENTERPRISE:\n'
        "        chosen = max(tier_discount, coupon_discount)"
    )
    ev_start = doc.text.index(ev_quote)
    ev_end = ev_start + len(ev_quote)
    ok = client.parse_response(
        data={
            "request_id": "req_01ok",
            "model": "osp-gen1",
            "lane": "short",
            "status": "answered",
            "uncertain": False,
            "confidence": 0.98,
            "spans": [
                {
                    "source_id": doc.source_id,
                    "start": start,
                    "end": end,
                    "text": quote,
                    "score": 0.98,
                }
            ],
            "evidence": [
                {
                    "source_id": doc.source_id,
                    "start": ev_start,
                    "end": ev_end,
                    "text": ev_quote,
                }
            ],
            "diagnostics": {"latency_ms": 62.5},
            "billing": {
                "input_tokens": 520,
                "nano_usd_per_token": 30,
                "amount_nano_usd": 15600,
                "price_version": "osp-gen1-v1",
                "status": "settled",
            },
        },
        docs_by_id={doc.source_id: doc},
        end_to_end_ms=115.0,
    )
    assert ok.receipt.status == "answered"
    assert ok.end_to_end_ms == 115.0
    assert ok.provider_latency_ms == 62.5
    assert ok.selector_tokens == 520
    assert ok.measured_cost == 0.0000156
    assert ok.receipt.line_start == 24
    assert len(ok.evidence_receipts) == 1
    assert ok.evidence_receipts[0].quoted_text == ev_quote
    assert (ok.evidence_receipts[0].line_start, ok.evidence_receipts[0].line_end) == (24, 25)

    # Clean abstention on empty/insufficient with zero spans
    abstained = client.parse_response(
        data={"request_id": "req_02", "model": "osp-gen1", "status": "empty", "spans": []},
        docs_by_id={doc.source_id: doc},
        end_to_end_ms=40.0,
    )
    assert abstained.receipt.status == "abstained"

    # Malformed / unexpected status MUST be status="error", NOT "abstained"
    bad_status = client.parse_response(
        data={"request_id": "req_03", "model": "osp-gen1", "status": "failed", "spans": []},
        docs_by_id={doc.source_id: doc},
        end_to_end_ms=40.0,
    )
    assert bad_status.receipt.status == "error"

    explicit_error = client.parse_response(
        data={"request_id": "req_03b", "model": "osp-gen1", "status": "error", "spans": []},
        docs_by_id={doc.source_id: doc},
        end_to_end_ms=40.0,
    )
    assert explicit_error.receipt.status == "error"

    # "answered" with zero spans MUST be status="error", NOT "abstained"
    empty_answered = client.parse_response(
        data={"request_id": "req_04", "model": "osp-gen1", "status": "answered", "spans": []},
        docs_by_id={doc.source_id: doc},
        end_to_end_ms=40.0,
    )
    assert empty_answered.receipt.status == "error"

    # "empty" / "insufficient" with a trailing low-confidence span MUST abstain cleanly
    stray_empty = client.parse_response(
        data={
            "request_id": "req_05",
            "model": "osp-gen1",
            "status": "empty",
            "spans": [{"source_id": doc.source_id, "start": start, "end": end, "text": quote}],
            "evidence": [{"source_id": doc.source_id, "start": ev_start, "end": ev_end, "text": ev_quote}],
        },
        docs_by_id={doc.source_id: doc},
        end_to_end_ms=40.0,
    )
    assert stray_empty.receipt.status == "abstained"
    assert stray_empty.error_message is None
    assert stray_empty.api_status == "empty"
    assert stray_empty.diagnostics_note is not None
    assert "empty" in stray_empty.diagnostics_note
