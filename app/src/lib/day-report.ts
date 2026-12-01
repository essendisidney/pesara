// The day report: one shape for the Admin screen and the PDF.
import { supabase } from './supabase';

type N = number;
export type DayReport = {
  day: string;
  payouts: { name: string | null; member_no: string | null; ref: string; officer: string | null; stock_minor: N; price_minor: N; payout_ref: string | null; at: string; signed: boolean }[];
  fees: { name: string | null; kind: string; amount_minor: N; reference: string }[];
  repayments: { name: string | null; ref: string; amount_minor: N; reference: string }[];
  collections: { officer: string; mpesa_ref: string; amount_minor: N; status: string }[];
  new_members: { name: string | null; member_no: string | null }[];
  signed_today: N;
  unsigned_paid_out: { name: string | null; ref: string }[];
  registration_owed: { name: string | null; amount_minor: N }[];
  waiting_approval: N;
  due_next_day: { n: N; amount_minor: N };
  overdue: { members: N; amount_minor: N };
  position: { owed_by_members_minor: N; open_orders: N; owed_to_staff_minor: N; kcb_minor: N; charges_today_minor: N };
};

export async function loadDayReport(day: string | null) {
  const { data, error } = await supabase.rpc('day_report', { p_day: day });
  if (error) throw error;
  return data as DayReport;
}

const sum = (xs: { [k: string]: unknown }[], k: string) => xs.reduce((a, x) => a + Number(x[k] ?? 0), 0);
export const dayTotals = (r: DayReport) => ({
  stock: sum(r.payouts, 'stock_minor'), price: sum(r.payouts, 'price_minor'), fees: sum(r.fees, 'amount_minor'), repaid: sum(r.repayments, 'amount_minor'),
});

/** YYYY-MM-DD plus or minus days, without time-zone drift. */
export function shiftDay(day: string, by: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}
