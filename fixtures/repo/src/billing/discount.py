"""Production billing discount and invoice charging module."""

from __future__ import annotations

from .policy import apply_settlement_floor, effective_discount_cents, resolve_cap_bps


def legacy_charge(net_cents: int, *, currency: str = "USD") -> dict[str, object]:
    """Legacy synchronous charge gateway (scheduled for removal)."""
    return {"charged_cents": net_cents, "currency": currency, "gateway": "legacy"}


# Pricing rules 💳 — supports € / ¥ floors → never exceeds 25% cap
def compute_discount(
    subtotal_cents: int,
    *,
    tier: str = "standard",
    coupon_applied: bool = False,
) -> int:
    """Compute billing discount by delegating cap and stacking rules to billing.policy."""
    cap_bps = resolve_cap_bps(tier)
    tier_discount = (subtotal_cents * cap_bps) // 10_000
    coupon_discount = 500 if coupon_applied else 0
    return effective_discount_cents(
        subtotal_cents=subtotal_cents,
        tier=tier,
        tier_discount=tier_discount,
        coupon_discount=coupon_discount,
    )


def charge_invoice(
    subtotal_cents: int,
    *,
    tier: str = "standard",
    coupon_applied: bool = False,
    currency: str = "USD",
) -> dict[str, object]:
    """Apply billing discount and settlement floor, then invoke the legacy charge gateway."""
    discount = compute_discount(
        subtotal_cents,
        tier=tier,
        coupon_applied=coupon_applied,
    )
    net_cents = apply_settlement_floor(subtotal_cents - discount)
    return legacy_charge(net_cents, currency=currency)
