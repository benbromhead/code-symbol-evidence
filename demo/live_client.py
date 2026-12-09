"""Optional opt-in Lanius API client matching the verified POST /v1/extract contract.

Uses only Python stdlib (urllib.request). Never falls back to fixture mode,
redacts LANIUS_API_KEY from all error messages/reprs, and keeps API errors
strictly separate from abstentions.
"""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any

from .corpus import RepoFile
from .receipts import EvidenceReceipt, build_receipt

DEFAULT_API_BASE = "https://api.lanius.ai"
DEFAULT_MODEL = "osp-gen1"
DEFAULT_EFFORT = "auto"
DEFAULT_MAX_CALLS = 6


class LiveApiError(RuntimeError):
    """Raised when live mode cannot run or the request cap is exceeded."""


@dataclass(frozen=True)
class LiveConfig:
    """Validated runtime configuration for --mode live."""

    api_key: str
    api_base: str = DEFAULT_API_BASE
    model: str = DEFAULT_MODEL
    effort: str = DEFAULT_EFFORT
    max_calls: int = DEFAULT_MAX_CALLS
    timeout_s: float = 30.0

    def __repr__(self) -> str:
        return (
            f"LiveConfig(api_key='<redacted>', api_base={self.api_base!r}, "
            f"model={self.model!r}, effort={self.effort!r}, "
            f"max_calls={self.max_calls!r}, timeout_s={self.timeout_s!r})"
        )


@dataclass(frozen=True)
class LiveExtractResult:
    """Structured result of a single POST /v1/extract call."""

    receipt: EvidenceReceipt
    answer: str | None
    request_id: str | None
    model: str | None
    api_status: str | None
    end_to_end_ms: float
    provider_latency_ms: float | None
    selector_tokens: int | None
    measured_cost: float | None
    evidence_receipts: tuple[EvidenceReceipt, ...] = ()
    diagnostics_note: str | None = None
    error_message: str | None = None


def _redact_secret(text: str, secret: str) -> str:
    if not secret:
        return text
    return text.replace(secret, "<redacted>")


def load_live_config(
    *,
    max_calls: int = DEFAULT_MAX_CALLS,
    model: str = DEFAULT_MODEL,
    effort: str = DEFAULT_EFFORT,
    timeout_s: float = 30.0,
) -> LiveConfig:
    """Load and validate live-mode configuration from environment variables."""
    api_key = os.environ.get("LANIUS_API_KEY", "").strip()
    if not api_key:
        raise LiveApiError(
            "LANIUS_API_KEY environment variable is required for --mode live. "
            "Set LANIUS_API_KEY and re-run; refusing to fall back to fixture mode."
        )
    if max_calls < 1:
        raise LiveApiError("--max-calls must be >= 1 in --mode live.")
    api_base = os.environ.get("LANIUS_API_BASE", DEFAULT_API_BASE).strip() or DEFAULT_API_BASE
    return LiveConfig(
        api_key=api_key,
        api_base=api_base.rstrip("/"),
        model=model,
        effort=effort,
        max_calls=max_calls,
        timeout_s=timeout_s,
    )


class LaniusClient:
    """Minimal stdlib client for POST /v1/extract with an explicit call cap."""

    def __init__(self, config: LiveConfig) -> None:
        self._config = config
        self._calls_made = 0

    @property
    def calls_made(self) -> int:
        return self._calls_made

    @property
    def max_calls(self) -> int:
        return self._config.max_calls

    def build_request_payload(
        self,
        question: str,
        sources: list[RepoFile],
    ) -> dict[str, Any]:
        """Build the POST /v1/extract JSON body from unlabelled candidate files only."""
        return {
            "question": question,
            "sources": [
                {
                    "source_id": doc.source_id,
                    "name": doc.path,
                    "text": doc.text,
                }
                for doc in sources
            ],
            "model": self._config.model,
            "effort": self._config.effort,
            "return_evidence": True,
        }

    def extract(
        self,
        question: str,
        sources: list[RepoFile],
    ) -> LiveExtractResult:
        """Call POST /v1/extract, enforce call cap, and build an EvidenceReceipt."""
        if self._calls_made >= self._config.max_calls:
            raise LiveApiError(
                f"Live call cap reached ({self._config.max_calls} calls). "
                "Increase --max-calls explicitly to dispatch more live requests."
            )

        self._calls_made += 1
        payload = self.build_request_payload(question, sources)
        body = json.dumps(payload).encode("utf-8")
        url = f"{self._config.api_base}/v1/extract"
        req = urllib.request.Request(
            url,
            data=body,
            method="POST",
            headers={
                "Authorization": f"Bearer {self._config.api_key}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
        )

        docs_by_id = {doc.source_id: doc for doc in sources}
        started = time.perf_counter()
        try:
            with urllib.request.urlopen(req, timeout=self._config.timeout_s) as resp:
                raw_response = resp.read().decode("utf-8")
            elapsed_ms = round((time.perf_counter() - started) * 1000.0, 3)
        except urllib.error.HTTPError as exc:
            elapsed_ms = round((time.perf_counter() - started) * 1000.0, 3)
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="replace")
            except Exception:
                err_body = ""
            safe_msg = _redact_secret(
                f"HTTP {exc.code} from Lanius API: {err_body[:300]}",
                self._config.api_key,
            )
            return LiveExtractResult(
                receipt=build_receipt(status="error"),
                answer=None,
                request_id=None,
                model=self._config.model,
                api_status=f"http_{exc.code}",
                end_to_end_ms=elapsed_ms,
                provider_latency_ms=None,
                selector_tokens=None,
                measured_cost=None,
                error_message=safe_msg,
            )
        except Exception as exc:
            elapsed_ms = round((time.perf_counter() - started) * 1000.0, 3)
            safe_msg = _redact_secret(str(exc), self._config.api_key)
            return LiveExtractResult(
                receipt=build_receipt(status="error"),
                answer=None,
                request_id=None,
                model=self._config.model,
                api_status="transport_error",
                end_to_end_ms=elapsed_ms,
                provider_latency_ms=None,
                selector_tokens=None,
                measured_cost=None,
                error_message=safe_msg,
            )

        try:
            parsed_json = json.loads(raw_response)
        except json.JSONDecodeError as exc:
            safe_msg = _redact_secret(f"Invalid JSON from Lanius API: {exc}", self._config.api_key)
            return LiveExtractResult(
                receipt=build_receipt(status="error"),
                answer=None,
                request_id=None,
                model=self._config.model,
                api_status="decode_error",
                end_to_end_ms=elapsed_ms,
                provider_latency_ms=None,
                selector_tokens=None,
                measured_cost=None,
                error_message=safe_msg,
            )

        return self.parse_response(
            data=parsed_json,
            docs_by_id=docs_by_id,
            end_to_end_ms=elapsed_ms,
        )

    def parse_response(
        self,
        *,
        data: dict[str, Any],
        docs_by_id: dict[str, RepoFile],
        end_to_end_ms: float,
    ) -> LiveExtractResult:
        """Parse a verified /v1/extract 200 JSON payload into an EvidenceReceipt."""
        request_id = data.get("request_id")
        model = data.get("model") or self._config.model
        api_status = data.get("status")
        diagnostics = data.get("diagnostics") or {}
        billing = data.get("billing") or {}

        provider_latency = diagnostics.get("latency_ms")
        provider_latency_ms = float(provider_latency) if provider_latency is not None else None
        input_tokens = billing.get("input_tokens")
        selector_tokens = int(input_tokens) if input_tokens is not None else None
        amount_nano = billing.get("amount_nano_usd")
        measured_cost = (
            float(amount_nano) / 1_000_000_000.0 if amount_nano is not None else None
        )

        raw_spans = data.get("spans")
        spans = list(raw_spans) if isinstance(raw_spans, list) else []
        raw_evidence = data.get("evidence")
        evidence_spans = list(raw_evidence) if isinstance(raw_evidence, list) else []

        # When the API reports empty/insufficient, treat cleanly as abstained even if
        # a low-confidence trailing span or evidence span was attached.
        if api_status in {"empty", "insufficient"}:
            note: str | None = None
            if spans or evidence_spans:
                note = (
                    f"API status={api_status!r} treated as abstained "
                    f"(discarded {len(spans)} trailing span(s), {len(evidence_spans)} evidence span(s))"
                )
            return LiveExtractResult(
                receipt=build_receipt(status="abstained"),
                answer=None,
                request_id=request_id,
                model=model,
                api_status=api_status,
                end_to_end_ms=end_to_end_ms,
                provider_latency_ms=provider_latency_ms,
                selector_tokens=selector_tokens,
                measured_cost=measured_cost,
                diagnostics_note=note,
            )

        if api_status == "partial":
            return LiveExtractResult(
                receipt=build_receipt(status="ambiguous"),
                answer=None,
                request_id=request_id,
                model=model,
                api_status=api_status,
                end_to_end_ms=end_to_end_ms,
                provider_latency_ms=provider_latency_ms,
                selector_tokens=selector_tokens,
                measured_cost=measured_cost,
            )

        if api_status != "answered":
            return LiveExtractResult(
                receipt=build_receipt(status="error"),
                answer=None,
                request_id=request_id,
                model=model,
                api_status=str(api_status),
                end_to_end_ms=end_to_end_ms,
                provider_latency_ms=provider_latency_ms,
                selector_tokens=selector_tokens,
                measured_cost=measured_cost,
                error_message=f"Unexpected Lanius API status: {api_status!r}",
            )

        if not spans:
            return LiveExtractResult(
                receipt=build_receipt(status="error"),
                answer=None,
                request_id=request_id,
                model=model,
                api_status=api_status,
                end_to_end_ms=end_to_end_ms,
                provider_latency_ms=provider_latency_ms,
                selector_tokens=selector_tokens,
                measured_cost=measured_cost,
                error_message="API status 'answered' returned zero spans",
            )

        def _span_to_receipt(sp: dict[str, Any]) -> tuple[EvidenceReceipt, str | None]:
            sid = sp.get("source_id")
            src_doc = docs_by_id.get(sid)
            if src_doc is None:
                return (
                    build_receipt(
                        status="answered",
                        source_id=sid,
                        start=sp.get("start"),
                        end=sp.get("end"),
                        quoted_text=sp.get("text"),
                    ),
                    f"Returned source_id {sid!r} was not in submitted sources",
                )
            return (
                build_receipt(
                    status="answered",
                    submitted_text=src_doc.text,
                    source_id=src_doc.source_id,
                    repo=src_doc.repo,
                    commit=src_doc.commit,
                    path=src_doc.path,
                    start=sp.get("start"),
                    end=sp.get("end"),
                    quoted_text=sp.get("text"),
                ),
                None,
            )

        primary = spans[0]
        receipt, primary_err = _span_to_receipt(primary)
        ev_receipts: list[EvidenceReceipt] = []
        ev_errors: list[str] = []
        for ev_sp in evidence_spans:
            ev_rec, ev_err = _span_to_receipt(ev_sp)
            ev_receipts.append(ev_rec)
            if ev_err is not None:
                ev_errors.append(ev_err)

        combined_err = primary_err or (ev_errors[0] if ev_errors else None)
        return LiveExtractResult(
            receipt=receipt,
            answer=primary.get("text"),
            request_id=request_id,
            model=model,
            api_status=api_status,
            end_to_end_ms=end_to_end_ms,
            provider_latency_ms=provider_latency_ms,
            selector_tokens=selector_tokens,
            measured_cost=measured_cost,
            evidence_receipts=tuple(ev_receipts),
            error_message=combined_err,
        )
