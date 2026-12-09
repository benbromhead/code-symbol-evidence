"""Billing policy rules: discount caps, coupon stacking, and settlement floor."""

from __future__ import annotations

ALLOW_COUPON_STACKING_FOR_ENTERPRISE = False
MIN_SETTLEMENT_CENTS = 50


def resolve_cap_bps(tier: str) -> int:
    """Return the maximum tier discount in basis points."""
    if tier == "enterprise":
        return 2500
    return 1500


def effective_discount_cents(
    *,
    subtotal_cents: int,
    tier: str,
    tier_discount: int,
    coupon_discount: int,
) -> int:
    """Resolve final discount cents under billing stacking policy."""
    if tier == "enterprise" and not ALLOW_COUPON_STACKING_FOR_ENTERPRISE:
        chosen = max(tier_discount, coupon_discount)
    else:
        chosen = tier_discount + coupon_discount
    hard_cap = (subtotal_cents * 2500) // 10_000
    return min(chosen, hard_cap)


def apply_settlement_floor(net_cents: int) -> int:
    """Enforce the minimum non-zero settlement floor of 50 cents while preserving zero invoices."""
    if net_cents <= 0:
        return 0
    return max(net_cents, MIN_SETTLEMENT_CENTS)
