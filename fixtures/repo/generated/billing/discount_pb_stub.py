# DO NOT EDIT — GENERATED COPY from billing_v1.proto
"""Auto-generated compatibility stub for legacy billing wire schemas."""

from __future__ import annotations

DEPRECATED_CALL_DOC = "legacy_charge(net_cents)"


def compute_discount(
    subtotal_cents: int,
    *,
    tier: str = "legacy",
    coupon_applied: bool = False,
) -> int:
    """Generated v1 stub with stale 10% flat cap."""
    _ = (tier, coupon_applied)
    return (subtotal_cents * 1000) // 10_000
