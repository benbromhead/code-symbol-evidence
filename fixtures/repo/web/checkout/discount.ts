// Production TypeScript checkout helper (non-generated source)
export type Tier = "standard" | "enterprise";

export interface QuoteOptions {
  retries: number;
}

declare function fetchQuote(cartId: string, opts: QuoteOptions): Promise<number>;

// Historical note: fetchQuote(cartId, { retries: 0 }) was removed in v2.
export function computeDiscount(
  subtotalCents: number,
  tier: Tier = "standard",
): number {
  const bps = tier === "enterprise" ? 2500 : 1500;
  return Math.floor((subtotalCents * bps) / 10000);
}

export async function loadCheckoutQuote(cartId: string): Promise<number> {
  return await fetchQuote(cartId, { retries: 2 });
}
