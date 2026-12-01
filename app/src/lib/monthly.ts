// Month-by-month scorecard: the rows shown on Admin → Performance and printed in the monthly PDF.
// One definition for both, so the screen and the download never disagree.
import { supabase } from './supabase';

type N = number;
export type MonthMoney = {
  profit_earned_minor: N; processing_minor: N; joining_minor: N; maintenance_minor: N; income_minor: N;
  staff_minor: N; facilitation_minor: N; charges_minor: N; written_off_minor: N; costs_minor: N;
  owed_to_staff_end_minor: N; kcb_end_minor: N;
};
export type MonthRow = {
  month: string; running: boolean; days: N;
  members_joined: N; members_end: N; paid_registration: N; orders: N; repeat_orders: N; borrowers: N;
  lent_minor: N; sales_minor: N; profit_agreed_minor: N;
  due_n: N; on_time_n: N; due_minor: N; paid_of_due_minor: N; collected_minor: N;
  outstanding_end_minor: N; overdue_end_minor: N; late_borrowers_end: N;
  money: MonthMoney | null;
};
export type OfficerMonth = {
  month: string; registered: N; orders: N; lent_minor: N; due_minor: N; paid_of_due_minor: N; collected_minor: N; overdue_end_minor: N;
};
export type MonthlyReport = {
  as_of: string; finance: boolean; months: MonthRow[];
  officers: { name: string | null; phone: string; lent_minor: N; months: OfficerMonth[] }[];
};

export async function loadMonthly(months: number) {
  const { data, error } = await supabase.rpc('monthly_report', { p_months: months });
  if (error) throw error;
  return trimEmpty(data as MonthlyReport);
}

// Drop the empty months before Pesara's first activity, keeping at least two columns.
function trimEmpty(r: MonthlyReport): MonthlyReport {
  const busy = (m: MonthRow) => num(m.members_end) + num(m.orders) + num(m.paid_registration) + num(m.collected_minor)
    + (m.money ? num(m.money.income_minor) + num(m.money.costs_minor) : 0) > 0;
  const first = Math.min(Math.max(r.months.findIndex(busy), 0), Math.max(r.months.length - 2, 0));
  if (first === 0) return r;
  const keep = new Set(r.months.slice(first).map((m) => m.month));
  return { ...r, months: r.months.slice(first), officers: r.officers.map((o) => ({ ...o, months: o.months.filter((m) => keep.has(m.month)) })) };
}

const num = (v: N | null | undefined) => Number(v ?? 0);
const shillings = (minor: N) => Math.round(num(minor) / 100).toLocaleString('en-KE');
const rate = (part: N, whole: N) => (num(whole) > 0 ? num(part) / num(whole) : null);

export const monthLabel = (m: string, short = true) =>
  new Date(`${m}-01T00:00:00`).toLocaleDateString('en-KE', short ? { month: 'short', year: '2-digit' } : { month: 'long', year: 'numeric' });

type Kind = 'count' | 'ksh' | 'pct';
type Def = { label: string; kind: Kind; get: (m: MonthRow) => N | null; flow?: boolean; lowerIsBetter?: boolean };
export type Line = { label: string; values: string[]; change: string; tone: 'good' | 'bad' | 'neutral' };
export type Section = { title: string; lines: Line[] };

function show(kind: Kind, v: N | null) {
  if (v == null) return '—';
  if (kind === 'pct') return `${Math.round(v * 100)}%`;
  if (kind === 'ksh') return shillings(v);
  return String(Math.round(v));
}

// Change between the last two complete months: percentage points for rates, percent for the rest.
function changeOf(d: Def, before: MonthRow | undefined, after: MonthRow | undefined): Pick<Line, 'change' | 'tone'> {
  if (!before || !after) return { change: '—', tone: 'neutral' };
  const a = d.get(before), b = d.get(after);
  if (a == null || b == null) return { change: '—', tone: 'neutral' };
  let change: string; let delta: number;
  if (d.kind === 'pct') {
    delta = Math.round((b - a) * 100);
    change = delta === 0 ? 'same' : `${delta > 0 ? '+' : ''}${delta} pts`;
  } else if (a === 0) {
    delta = b; change = b === 0 ? 'same' : 'new';
  } else {
    delta = Math.round(((b - a) / Math.abs(a)) * 100);
    change = delta === 0 ? 'same' : `${delta > 0 ? '+' : ''}${delta}%`;
  }
  const better = d.lowerIsBetter ? delta < 0 : delta > 0;
  return { change, tone: delta === 0 || change === 'new' ? 'neutral' : better ? 'good' : 'bad' };
}

const GROWTH: Def[] = [
  { label: 'New members', kind: 'count', get: (m) => m.members_joined },
  { label: 'Members at month end', kind: 'count', get: (m) => m.members_end },
  { label: 'Registrations paid', kind: 'count', get: (m) => m.paid_registration },
  { label: 'Orders funded', kind: 'count', get: (m) => m.orders },
  { label: 'Repeat orders', kind: 'count', get: (m) => m.repeat_orders },
  { label: 'Stock bought (KSh)', kind: 'ksh', get: (m) => m.lent_minor },
  { label: 'Average order (KSh)', kind: 'ksh', get: (m) => (m.orders ? num(m.lent_minor) / num(m.orders) : null) },
  { label: 'Sales agreed (KSh)', kind: 'ksh', get: (m) => m.sales_minor },
  { label: 'Profit agreed (KSh)', kind: 'ksh', get: (m) => m.profit_agreed_minor },
];
const REPAY: Def[] = [
  { label: 'Weekly payments due', kind: 'count', get: (m) => m.due_n },
  { label: 'Paid on time', kind: 'pct', get: (m) => rate(m.on_time_n, m.due_n) },
  { label: 'Due (KSh)', kind: 'ksh', get: (m) => m.due_minor },
  { label: 'Collection rate', kind: 'pct', get: (m) => rate(m.paid_of_due_minor, m.due_minor) },
  { label: 'Collected (KSh)', kind: 'ksh', get: (m) => m.collected_minor },
];
const RISK: Def[] = [
  { label: 'Owed to Pesara (KSh)', kind: 'ksh', get: (m) => m.outstanding_end_minor },
  { label: 'Overdue (KSh)', kind: 'ksh', get: (m) => m.overdue_end_minor, lowerIsBetter: true },
  { label: 'Overdue share', kind: 'pct', get: (m) => rate(m.overdue_end_minor, m.outstanding_end_minor), lowerIsBetter: true },
  { label: 'Members behind', kind: 'count', get: (m) => m.late_borrowers_end, lowerIsBetter: true },
];
const MONEY: Def[] = [
  { label: 'Profit earned (KSh)', kind: 'ksh', get: (m) => m.money && m.money.profit_earned_minor },
  { label: 'Processing fees (KSh)', kind: 'ksh', get: (m) => m.money && m.money.processing_minor },
  { label: 'Registration and books (KSh)', kind: 'ksh', get: (m) => m.money && m.money.joining_minor },
  { label: 'Maintenance fees (KSh)', kind: 'ksh', get: (m) => m.money && m.money.maintenance_minor },
  { label: 'Income (KSh)', kind: 'ksh', get: (m) => m.money && m.money.income_minor },
  { label: 'Staff pay (KSh)', kind: 'ksh', get: (m) => m.money && m.money.staff_minor, lowerIsBetter: true },
  { label: 'Facilitation (KSh)', kind: 'ksh', get: (m) => m.money && m.money.facilitation_minor, lowerIsBetter: true },
  { label: 'Charges and SMS (KSh)', kind: 'ksh', get: (m) => m.money && m.money.charges_minor, lowerIsBetter: true },
  { label: 'Written off (KSh)', kind: 'ksh', get: (m) => m.money && m.money.written_off_minor, lowerIsBetter: true },
  { label: 'Costs (KSh)', kind: 'ksh', get: (m) => m.money && m.money.costs_minor, lowerIsBetter: true },
  { label: 'Result (KSh)', kind: 'ksh', get: (m) => m.money && num(m.money.income_minor) - num(m.money.costs_minor) },
  { label: 'Owed to staff at month end (KSh)', kind: 'ksh', get: (m) => m.money && m.money.owed_to_staff_end_minor, lowerIsBetter: true },
  { label: 'KCB at month end (KSh)', kind: 'ksh', get: (m) => m.money && m.money.kcb_end_minor },
];

/** The two months compared: the last two full months, or, until there are two, this month so far against last month. */
export function comparedMonths(r: MonthlyReport) {
  const done = r.months.filter((m) => !m.running);
  const running = r.months.find((m) => m.running);
  if (done.length < 2 && running && done.length === 1) return { before: done[0], after: running, partial: true };
  return { before: done[done.length - 2], after: done[done.length - 1], partial: false };
}

export function sections(r: MonthlyReport): Section[] {
  const { before, after } = comparedMonths(r);
  const build = (title: string, defs: Def[]): Section => ({
    title,
    lines: defs.map((d) => ({ label: d.label, values: r.months.map((m) => show(d.kind, d.get(m))), ...changeOf(d, before, after) })),
  });
  const out = [build('Growth', GROWTH), build('Repayments falling due', REPAY), build('Position at month end', RISK)];
  if (r.finance) out.push(build('Money (from the books)', MONEY));
  return out;
}

export function officerLines(o: MonthlyReport['officers'][number]) {
  return o.months.map((m) => ({
    month: m.month,
    cells: [monthLabel(m.month), String(m.registered), String(m.orders), shillings(m.lent_minor), shillings(m.collected_minor),
      show('pct', rate(m.paid_of_due_minor, m.due_minor)), shillings(m.overdue_end_minor)],
  }));
}
export const OFFICER_HEAD = ['Month', 'Joined', 'Orders', 'Bought', 'Collected', 'On due', 'Overdue'];

export function columnHeads(r: MonthlyReport) {
  return r.months.map((m) => (m.running ? `${monthLabel(m.month)}*` : monthLabel(m.month)));
}
export function changeHead(r: MonthlyReport) {
  const { before, after, partial } = comparedMonths(r);
  return before && after ? `${monthLabel(after.month)}${partial ? ' so far' : ''} vs ${monthLabel(before.month)}` : 'Change';
}
