// Turns the export_report() rows into an Excel workbook and downloads it (web).
import { Platform } from 'react-native';

import { toSheet, type Row } from './sheet';
import { supabase } from './supabase';

const SHEETS: [key: string, title: string][] = [
  ['members', 'Members'], ['orders', 'Orders'], ['schedule', 'Payment schedule'], ['payments', 'Payments'],
  ['collections', 'Collections'], ['officers', 'Field officers'], ['facilitation', 'Facilitation'], ['money', 'Money summary'],
];

const fmt = (m: unknown) => (m == null ? null : Math.round(Number(m) / 100));

export async function downloadReport(): Promise<string> {
  if (Platform.OS !== 'web') throw new Error('Downloads work in the browser at app.pesara.ke.');
  const [{ data: ex, error }, { data: team }, { data: perf }] = await Promise.all([
    supabase.rpc('export_report'), supabase.rpc('team_summary'), supabase.rpc('performance_report', { p_weeks: 13 }),
  ]);
  if (error || !ex) throw new Error(error?.message ?? 'Could not build the report.');
  const data = ex as Record<string, Row[] | null> & { generated: string };
  const t = team as { by_officer: { name: string | null; phone: string; signed_up: boolean; members: number; on_app: number; reg_paid: number; approved: number; open_orders: number }[] } | null;
  const p = perf as { officers: { phone: string; collected_minor: number; pending_minor: number; facilitation_minor: number; clients_due_minor: number; clients_paid_minor: number; late_clients: number; overdue_minor: number }[];
    money: null | Record<string, unknown> & { income: Record<string, number>; costs: Record<string, number> };
    repayment: Record<string, number> } | null;

  const officers: Row[] = (t?.by_officer ?? []).map((o) => {
    const q = p?.officers.find((x) => x.phone === o.phone);
    return {
      Officer: o.name ?? o.phone, Phone: o.phone, 'Signed in': o.signed_up ? 'Yes' : 'No', Members: o.members, 'On app': o.on_app,
      'Paid registration': o.reg_paid, Approved: o.approved, 'Repaying an order': o.open_orders,
      'Brought in (KSh)': fmt(q?.collected_minor), 'Waiting to check (KSh)': fmt(q?.pending_minor),
      "Clients' due so far (KSh)": fmt(q?.clients_due_minor), "Clients' paid (KSh)": fmt(q?.clients_paid_minor),
      'Late clients': q?.late_clients ?? 0, 'Overdue (KSh)': fmt(q?.overdue_minor), 'Facilitation (KSh)': fmt(q?.facilitation_minor),
    };
  });

  const money: Row[] = [];
  const add = (Item: string, v: unknown) => money.push({ Item, 'KSh': fmt(v) });
  if (p?.repayment) {
    add('Still owed to Pesara', p.repayment.portfolio_minor);
    add('On orders 1+ day late', p.repayment.par1_minor);
    add('On orders 7+ days late', p.repayment.par7_minor);
    add('On orders 30+ days late', p.repayment.par30_minor);
    add('Due in the next 7 days', p.repayment.next_7_days_minor);
    add('Written off', p.repayment.written_off_minor);
  }
  if (p?.money) {
    const m = p.money;
    add('Lent so far', m.lent_minor);
    add('Markup earned', m.income.markup_earned_minor); add('Markup still to earn', m.deferred_markup_minor);
    add('Processing fees', m.income.processing_minor); add('Registration fees', m.income.registration_minor);
    add('Passbooks and Group Books', m.income.books_minor); add('Maintenance fees', m.income.maintenance_minor);
    add('Facilitation', m.costs.facilitation_minor); add('M-Pesa and bank charges', m.costs.charges_minor); add('SMS', m.costs.sms_minor);
    add('KCB (per books)', m.kcb_minor); add('Pesara owes staff', m.owed_to_staff_minor);
  }

  const rows: Record<string, Row[] | null> = {
    members: data.members, orders: data.orders, schedule: data.schedule, payments: data.payments,
    collections: data.collections, facilitation: data.facilitation, officers, money: money.length ? money : null,
  };
  const { default: writeExcelFile } = await import('write-excel-file/universal');
  const sheets = SHEETS.filter(([k]) => rows[k] != null).map(([k, title]) => ({ data: toSheet(rows[k] as Row[]), sheet: title }));
  const blob = await writeExcelFile(sheets as never).toBlob();
  const name = `Pesara report ${data.generated.slice(0, 10)}.xlsx`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return name;
}
