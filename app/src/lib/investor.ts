// The investor view: the Mudaraba pool, the stock book it funds, repayments and default rates, and
// one investor's account. Totals only; the database never sends member names here.
import { formatDate } from './money';
import { supabase } from './supabase';

type N = number;
export type InvestorView = {
  as_of: string; admin: boolean;
  pool: { investors: N; capital_minor: N; book_minor: N; deployed_minor: N; idle_minor: N };
  portfolio: { orders: N; members: N; repeat_members: N; disbursed_minor: N; financed_minor: N; repaid_minor: N; outstanding_minor: N;
    avg_order_minor: N; open_orders: N; completed_orders: N };
  risk: { due_n: N; on_time_n: N; due_minor: N; paid_of_due_minor: N; par1_minor: N; par7_minor: N; par30_minor: N;
    seasoned_orders: N; seasoned_financed_minor: N; defaulted_orders: N; defaulted_financed_minor: N; recovered_orders: N;
    written_off_orders: N; written_off_minor: N; financed_minor: N; first_default_date: string | null; default_days: N };
  vintages: { month: string; orders: N; disbursed_minor: N; financed_minor: N; repaid_minor: N; outstanding_minor: N;
    late30_orders: N; defaulted_minor: N; written_off_minor: N }[];
  account: null | {
    id: string; name: string; phone: string; profit_share_pct: N; agreement_ref: string | null; status: string; since: string | null;
    capital_in_minor: N; capital_out_minor: N; losses_minor: N; capital_minor: N; profit_minor: N; profit_paid_minor: N;
    portion_now: N; annual_return_pct: N | null;
    allocations: { period: string; capital_minor: N; book_minor: N; portion: N; pool_profit_minor: N; profit_minor: N; loss_minor: N }[];
    movements: { date: string; kind: 'capital_in' | 'capital_out' | 'profit_paid'; amount_minor: N; reference: string }[];
  };
  investors: null | { id: string; name: string; phone: string; profit_share_pct: N; status: string; signed_in: boolean; capital_minor: N }[];
  months_to_share: string[] | null;
};

export async function loadInvestorView(investorId?: string | null) {
  const { data, error } = await supabase.rpc('investor_view', { p_investor: investorId ?? null });
  if (error) throw error;
  return data as InvestorView;
}

const n = (v: N | null | undefined) => Number(v ?? 0);
export const ratio = (part: N, whole: N) => (n(whole) > 0 ? n(part) / n(whole) : null);
export const pct = (r: number | null, digits = 0) => (r == null ? '—' : `${(r * 100).toFixed(digits)}%`);
export const shillings = (minor: N) => Math.round(n(minor) / 100).toLocaleString('en-KE');
export const MOVEMENT = { capital_in: 'Capital in', capital_out: 'Capital returned', profit_paid: 'Profit paid' } as const;
export const monthName = (m: string) => new Date(`${m.slice(0, 7)}-01T00:00:00`).toLocaleDateString('en-KE', { month: 'short', year: 'numeric' });

/** The headline measures an investor reads first, with plain-words definitions. */
export function headline(v: InvestorView) {
  const r = v.risk, p = v.portfolio;
  const seasoned = n(r.seasoned_orders) > 0;
  return [
    { key: 'collection', label: 'Collection rate', value: pct(ratio(r.paid_of_due_minor, r.due_minor), 1),
      note: n(r.due_n) ? `Of every shilling due so far, how much has been paid` : 'No repayments have fallen due yet' },
    { key: 'ontime', label: 'Paid on time', value: pct(ratio(r.on_time_n, r.due_n)), note: n(r.due_n) ? `${r.on_time_n} of ${r.due_n} weekly payments on or before the due day` : '—' },
    { key: 'par30', label: 'More than 30 days late', value: pct(ratio(r.par30_minor, p.outstanding_minor), 1), note: 'Share of money owed on orders with a payment 30+ days late' },
    { key: 'default', label: 'Default rate', value: seasoned ? pct(ratio(r.defaulted_orders, r.seasoned_orders), 1) : '—',
      note: seasoned ? `${r.defaulted_orders} of ${r.seasoned_orders} orders old enough to judge were ever 30+ days late or written off`
        : `No order is old enough yet. The first can be judged on ${r.first_default_date ? formatDate(r.first_default_date) : 'a later date'}.` },
    { key: 'loss', label: 'Loss rate', value: pct(ratio(r.written_off_minor, r.financed_minor), 2), note: 'Written off as a share of everything members agreed to pay' },
  ];
}
