"""Tests for EvidenceReceipt invariants, AST UTF-8 byte->codepoint conversion, and lines."""

from __future__ import annotations

from demo.corpus import load_input_manifest
from demo.receipts import (
    EvidenceReceipt,
    ast_pos_to_codepoint_offset,
    build_receipt,
    compute_text_sha256,
    derive_line_range,
    normalize_text,
    verify_receipt,
)


def test_unicode_code_point_offsets_distinct_from_utf8_and_utf16() -> None:
    manifest = load_input_manifest()
    doc = manifest.files_by_path["src/billing/discount.py"]
    target = (
        "def compute_discount(\n"
        "    subtotal_cents: int,\n"
        "    *,\n"
        '    tier: str = "standard",\n'
        "    coupon_applied: bool = False,\n"
        ") -> int:"
    )
    start = doc.text.index(target)
    end = start + len(target)

    utf8_start = len(doc.text[:start].encode("utf-8"))
    utf16_start = len(doc.text[:start].encode("utf-16-le")) // 2
    assert start != utf8_start
    assert start != utf16_start
    assert utf16_start != utf8_start

    receipt = build_receipt(
        status="answered",
        submitted_text=doc.text,
        source_id=doc.source_id,
        repo=doc.repo,
        commit=doc.commit,
        path=doc.path,
        start=start,
        end=end,
        quoted_text=target,
    )
    assert verify_receipt(receipt, doc.text).is_valid
    assert 0 <= receipt.start < receipt.end <= len(doc.text)
    assert doc.text[receipt.start : receipt.end] == receipt.quoted_text
    assert (receipt.line_start, receipt.line_end) == (14, 19)

    # Supplying UTF-8 byte offsets instead of Unicode code points MUST fail verification.
    wrong_utf8 = build_receipt(
        status="answered",
        submitted_text=doc.text,
        source_id=doc.source_id,
        start=utf8_start,
        end=utf8_start + len(target.encode("utf-8")),
        quoted_text=target,
    )
    assert not verify_receipt(wrong_utf8, doc.text).is_valid


def test_ast_utf8_col_to_codepoint_offset_with_multibyte_prefix_on_same_line() -> None:
    text = 'label = "💳 € →" + foo()\n'
    # Locate "foo()" in UTF-8 bytes on line 1
    byte_col = len('label = "💳 € →" + '.encode("utf-8"))
    char_col = len('label = "💳 € →" + ')
    assert byte_col != char_col
    offset = ast_pos_to_codepoint_offset(text, 1, byte_col)
    assert offset == char_col
    assert text[offset : offset + 5] == "foo()"


def test_derive_line_range_and_crlf_normalization() -> None:
    norm = normalize_text("one\r\ntwo\rthree\n")
    assert norm == "one\ntwo\nthree\n"
    assert derive_line_range(norm, 0, 3) == (1, 1)
    assert derive_line_range(norm, 0, 4) == (1, 1)
    assert derive_line_range(norm, 0, 5) == (1, 2)
    assert derive_line_range(norm, 4, 7) == (2, 2)
    assert derive_line_range(norm, 8, 13) == (3, 3)


def test_verify_receipt_rejects_invalid_invariants() -> None:
    text = "alpha\nbeta\ngamma\n"
    good = build_receipt(
        status="answered",
        submitted_text=text,
        source_id="s0",
        start=6,
        end=10,
        quoted_text="beta",
    )
    assert verify_receipt(good, text).is_valid

    bad_digest = EvidenceReceipt(**{**good.to_dict(), "submitted_text_sha256": "0" * 64})
    assert not verify_receipt(bad_digest, text).is_valid

    bad_quote = EvidenceReceipt(**{**good.to_dict(), "quoted_text": "BETA"})
    assert not verify_receipt(bad_quote, text).is_valid

    empty_span = EvidenceReceipt(**{**good.to_dict(), "start": 6, "end": 6, "quoted_text": ""})
    assert not verify_receipt(empty_span, text).is_valid

    bad_lines = EvidenceReceipt(**{**good.to_dict(), "line_start": 1, "line_end": 1})
    assert not verify_receipt(bad_lines, text).is_valid

    stray_abstain = EvidenceReceipt(
        status="abstained",
        start=0,
        end=5,
        quoted_text="alpha",
        submitted_text_sha256=compute_text_sha256(text),
    )
    assert not verify_receipt(stray_abstain, text).is_valid
