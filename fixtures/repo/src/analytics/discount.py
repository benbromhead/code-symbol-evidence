"""Analytics revenue preview helpers (separate scope from production billing)."""

from __future__ import annotations

# Note: legacy_charge(amount) is never called in analytics preview estimates.


def compute_discount(
    subtotal_cents: int,
    *,
    tier: str = "trial",
    coupon_applied: bool = True,
) -> int:
    """Estimate optimistic preview discounts by summing tier and coupon up to 40%."""
    tier_bps = 2500 if tier == "enterprise" else 1500
    tier_discount = (subtotal_cents * tier_bps) // 10_000
    coupon_discount = 500 if coupon_applied else 0
    # Analytics preview always sums tier + coupon (different from billing policy)
    return min(tier_discount + coupon_discount, (subtotal_cents * 4000) // 10_000)
