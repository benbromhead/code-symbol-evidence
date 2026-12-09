// @generated — DO NOT EDIT (mirrored from checkout_v1.schema.json)
export type Tier = "legacy";

export interface QuoteOptions {
  retries: number;
}

declare function fetchQuote(cartId: string, opts: QuoteOptions): Promise<number>;

export function computeDiscount(subtotalCents: number): number {
  return Math.floor((subtotalCents * 1000) / 10000);
}

export async function loadCheckoutQuote(cartId: string): Promise<number> {
  return await fetchQuote(cartId, { retries: 0 });
}
