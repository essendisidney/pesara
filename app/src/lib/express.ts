// Duka Stock Express pricing, mirroring the database (officer_express_order).
// The server is the source of truth; this is the preview the officer shows the member.
export const EXPRESS_PLANS = {
  duka_14: { weeks: 2, markupBps: 1000, label: '14 days · 2 payments' },
  duka_30: { weeks: 4, markupBps: 1200, label: '30 days · 4 payments' },
  duka_90: { weeks: 12, markupBps: 2400, label: '3 months · 12 payments' },
} as const;
export type ExpressPlan = keyof typeof EXPRESS_PLANS;
// Plans every client can choose. duka_90 is earned (see duka90_check in the database).
export const OPEN_PLANS: ExpressPlan[] = ['duka_14', 'duka_30'];

// Result of duka90_eligibility: whether a client may take a 3-month order, and how much.
export type Duka90 = {
  eligible: boolean; reasons: string[]; completed_orders: number; completed_3_month: number;
  cap_minor: number; max_weekly_minor: number; book_open_minor: number; book_3_month_minor: number;
};
/** Result of plan_eligibility for any plan. Plans without rules come back with has_rules false. */
export type PlanCheck = Omit<Duka90, 'max_weekly_minor'> & {
  plan: string; has_rules: boolean; label?: string; completed_ladder: number; max_weekly_minor: number | null;
};
/** Largest amount whose weekly payment fits a ceiling, for any plan. */
export function planFit(maxWeeklyMinor: number, plan: { weeks: number; deposit_bps: number; markup_bps: number }) {
  return Math.floor((maxWeeklyMinor * plan.weeks) / ((1 - plan.deposit_bps / 10000) * (1 + plan.markup_bps / 10000)) / 10000) * 10000;
}
/** Largest stock value whose 3-month weekly payment fits what the client has already paid on time. */
export function duka90Fit(maxWeeklyMinor: number) {
  return Math.floor((maxWeeklyMinor * 12) / (0.85 * 1.24) / 10000) * 10000;
}
export const DEPOSIT_BPS = 1500;

const roundShilling = (minor: number) => Math.round(minor / 100) * 100;

/** The same sum for any plan from financing_plans: deposit, then markup on what Pesara finances, split into weekly payments. */
export type PlanTerms = { weeks: number; markup_bps: number; deposit_bps: number };
export function planQuote(costMinor: number, p: PlanTerms) {
  const deposit = roundShilling((costMinor * p.deposit_bps) / 10000);
  const financed = costMinor - deposit;
  const markup = roundShilling((financed * p.markup_bps) / 10000);
  const price = financed + markup;
  const sh = price / 100;
  const base = Math.floor(sh / p.weeks);
  const extra = sh % p.weeks;
  const weekly = Array.from({ length: p.weeks }, (_, i) => (base + (i < extra ? 1 : 0)) * 100);
  return { deposit, financed, markup, price, weekly, weeks: p.weeks };
}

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
