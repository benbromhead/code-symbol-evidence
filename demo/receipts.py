"""Evidence receipt construction, UTF-8/AST coordinate conversion, and verification.

All span offsets use half-open Unicode code-point indices (`0 <= start < end <= len(text)`)
on LF-normalized UTF-8 text. Python's `ast` module reports column offsets in UTF-8 bytes,
so `ast_pos_to_codepoint_offset` explicitly translates line-local UTF-8 bytes into exact
Unicode code-point offsets.
"""

from __future__ import annotations

import hashlib
from dataclasses import asdict, dataclass
from typing import Any

TEXT_NORMALIZATION = (
    "CRLF/CR converted to LF (\\n); UTF-8 decoded; "
    "offsets in Unicode code points (Python str index)"
)

VALID_STATUSES = frozenset({"answered", "abstained", "error", "ambiguous"})


def normalize_text(raw: str) -> str:
    """Normalize CRLF and CR line endings to LF without altering Unicode code points."""
    return raw.replace("\r\n", "\n").replace("\r", "\n")


def compute_text_sha256(text: str) -> str:
    """Return the SHA-256 hex digest of UTF-8 encoded normalized text."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def derive_line_range(text: str, start: int, end: int) -> tuple[int, int]:
    """Derive 1-based inclusive (line_start, line_end) from exact submitted text."""
    if (
        isinstance(start, bool)
        or isinstance(end, bool)
        or not isinstance(start, int)
        or not isinstance(end, int)
    ):
        raise ValueError("start and end must be integers")
    if not (0 <= start < end <= len(text)):
        raise ValueError(
            f"Invalid half-open span [{start}, {end}) for text length {len(text)}"
        )
    line_start = text.count("\n", 0, start) + 1
    line_end = text.count("\n", 0, end - 1) + 1
    return line_start, line_end


def ast_pos_to_codepoint_offset(text: str, lineno: int, col_utf8_bytes: int) -> int:
    """Convert Python AST (1-based lineno, UTF-8 byte col_offset) to a code-point index."""
    lines = text.splitlines(keepends=True)
    if lineno < 1 or lineno > len(lines):
        raise ValueError(f"Line number {lineno} out of range for {len(lines)} lines")
    prefix_chars = sum(len(line) for line in lines[: lineno - 1])
    line_bytes = lines[lineno - 1].encode("utf-8")
    col_chars = len(line_bytes[:col_utf8_bytes].decode("utf-8"))
    return prefix_chars + col_chars


@dataclass(frozen=True)
class EvidenceReceipt:
    """Auditable code evidence receipt pinned to repo, commit, path, and text digest."""

    status: str
    source_id: str | None = None
    repo: str | None = None
    commit: str | None = None
    path: str | None = None
    submitted_text_sha256: str | None = None
    start: int | None = None
    end: int | None = None
    quoted_text: str | None = None
    line_start: int | None = None
    line_end: int | None = None
    text_normalization: str = TEXT_NORMALIZATION

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class ReceiptValidation:
    """Result of validating an EvidenceReceipt against exact submitted text."""

    is_valid: bool
    reasons: tuple[str, ...] = ()


def build_receipt(
    *,
    status: str,
    submitted_text: str | None = None,
    source_id: str | None = None,
    repo: str | None = None,
    commit: str | None = None,
    path: str | None = None,
    start: int | None = None,
    end: int | None = None,
    quoted_text: str | None = None,
) -> EvidenceReceipt:
    """Construct an EvidenceReceipt and derive 1-based line ranges when offsets are valid."""
    digest = compute_text_sha256(submitted_text) if submitted_text is not None else None
    line_start: int | None = None
    line_end: int | None = None
    if (
        submitted_text is not None
        and start is not None
        and end is not None
        and not isinstance(start, bool)
        and not isinstance(end, bool)
        and 0 <= start < end <= len(submitted_text)
    ):
        line_start, line_end = derive_line_range(submitted_text, start, end)

    return EvidenceReceipt(
        status=status,
        source_id=source_id,
        repo=repo,
        commit=commit,
        path=path,
        submitted_text_sha256=digest,
        start=start,
        end=end,
        quoted_text=quoted_text,
        line_start=line_start,
        line_end=line_end,
        text_normalization=TEXT_NORMALIZATION,
    )


def verify_receipt(
    receipt: EvidenceReceipt,
    submitted_text: str | None,
) -> ReceiptValidation:
    """Validate receipt status, digest, Unicode code-point slice, and 1-based lines."""
    reasons: list[str] = []

    if receipt.status not in VALID_STATUSES:
        reasons.append(f"Unsupported receipt status: {receipt.status!r}")
        return ReceiptValidation(is_valid=False, reasons=tuple(reasons))

    if receipt.status != "answered":
        if any(
            v is not None
            for v in (receipt.start, receipt.end, receipt.quoted_text)
        ):
            reasons.append(
                f"Non-answered status {receipt.status!r} must not carry a span slice"
            )
        return ReceiptValidation(is_valid=not reasons, reasons=tuple(reasons))

    if submitted_text is None:
        reasons.append("Submitted source text is missing for answered receipt")
        return ReceiptValidation(is_valid=False, reasons=tuple(reasons))

    if receipt.submitted_text_sha256 != compute_text_sha256(submitted_text):
        reasons.append("submitted_text_sha256 does not match exact submitted text")

    if (
        receipt.start is None
        or receipt.end is None
        or isinstance(receipt.start, bool)
        or isinstance(receipt.end, bool)
    ):
        reasons.append("start and end must be integers for answered receipts")
        return ReceiptValidation(is_valid=False, reasons=tuple(reasons))

    if not (0 <= receipt.start < receipt.end <= len(submitted_text)):
        reasons.append(
            f"Offsets [{receipt.start}, {receipt.end}) out of bounds for text length {len(submitted_text)}"
        )
        return ReceiptValidation(is_valid=False, reasons=tuple(reasons))

    if submitted_text[receipt.start : receipt.end] != receipt.quoted_text:
        reasons.append("submitted_text[start:end] does not equal receipt.quoted_text")

    expected_ls, expected_le = derive_line_range(
        submitted_text, receipt.start, receipt.end
    )
    if receipt.line_start != expected_ls or receipt.line_end != expected_le:
        reasons.append(
            f"Derived line range ({receipt.line_start}, {receipt.line_end}) "
            f"does not match expected ({expected_ls}, {expected_le})"
        )

    return ReceiptValidation(is_valid=not reasons, reasons=tuple(reasons))
