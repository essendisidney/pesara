// Duka Stock Express pricing, mirroring the database (officer_express_order).
// The server is the source of truth; this is the preview the officer shows the member.
export const EXPRESS_PLANS = {
  duka_14: { weeks: 2, markupBps: 1000, label: '14 days · 2 payments' },
  duka_30: { weeks: 4, markupBps: 1200, label: '30 days · 4 payments' },
} as const;
export type ExpressPlan = keyof typeof EXPRESS_PLANS;
export const DEPOSIT_BPS = 1500;

const roundShilling = (minor: number) => Math.round(minor / 100) * 100;

export function expressQuote(costMinor: number, plan: ExpressPlan) {
  const p = EXPRESS_PLANS[plan];
  const deposit = roundShilling((costMinor * DEPOSIT_BPS) / 10000);
  const financed = costMinor - deposit;
  const markup = roundShilling((financed * p.markupBps) / 10000);
  const price = financed + markup;
  // Whole shillings per week; the first payments carry any leftover shilling.
  const sh = price / 100;
  const base = Math.floor(sh / p.weeks);
  const extra = sh % p.weeks;
  const weekly = Array.from({ length: p.weeks }, (_, i) => (base + (i < extra ? 1 : 0)) * 100);
  return { deposit, financed, markup, price, weekly, weeks: p.weeks };
}

// Processing fee bands on the amount after the deposit, mirroring processing_fee_for (KSh).
const FEE_BANDS: [number, number][] = [[5000, 500], [15000, 1000], [20000, 1500], [30000, 2000], [50000, 3000], [70000, 4000], [Infinity, 5000]];
export function processingFee(financedMinor: number) {
  const sh = financedMinor / 100;
  return (FEE_BANDS.find(([upTo]) => sh <= upTo) ?? FEE_BANDS[FEE_BANDS.length - 1])[1] * 100;
}
