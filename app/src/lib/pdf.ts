// Pesara documents as PDF: payslips, the payroll report, order statements and the business report.
// One house style for all of them: letterhead with the logo, a gold rule, green table headings,
// amounts right-aligned with two decimals where there are cents, and a footer with page numbers and
// who the copy was made for. Built in the browser; nothing leaves the phone except the file itself.
import { Platform } from 'react-native';

import { formatAmount, formatDate } from './money';
import { PAYBILL, PAY_ACCOUNT } from './pay-to';
import { supabase } from './supabase';

type Doc = import('jspdf').jsPDF;
type Cell = string | number;

const GREEN: [number, number, number] = [12, 61, 56];
const GOLD: [number, number, number] = [210, 178, 124];
const INK: [number, number, number] = [23, 33, 30];
const MUTED: [number, number, number] = [94, 110, 104];
const ZEBRA: [number, number, number] = [243, 246, 244];
const M = 16; // page margin, mm

const amt = (m: number | string | null | undefined) => formatAmount(m == null ? null : Number(m));
const month = (iso: string) => new Date(iso.slice(0, 10) + 'T00:00:00').toLocaleDateString('en-KE', { month: 'long', year: 'numeric' });
const today = () => new Date().toLocaleDateString('en-KE', { day: '2-digit', month: 'short', year: 'numeric' });
const now = () => new Date().toLocaleString('en-KE', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const masked = (phone?: string | null) => (phone && phone.length >= 12 ? `0${phone.slice(3, 6)} xxx ${phone.slice(-3)}` : '');
const phone0 = (p?: string | null) => (p ? `0${p.slice(3, 6)} ${p.slice(6, 9)} ${p.slice(9)}` : '');

// A short code printed in the stamp, tied to the document's reference and issue date.
function checkCode(seed: string) {
  let h = 2166136261;
  for (const ch of seed + today()) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const x = h.toString(16).toUpperCase().padStart(8, '0');
  return `CHECK ${x.slice(0, 4)}-${x.slice(4)}`;
}

let logo: string | null = null;
async function logoData() {
  if (logo) return logo;
  try {
    const blob = await (await fetch('/logo192-b.png')).blob();
    logo = await new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = bad; r.readAsDataURL(blob); });
  } catch { logo = null; }
  return logo;
}

class Sheet {
  y = 0;
  doc: Doc;
  auto: (d: Doc, o: object) => void;
  private title: string;
  private ref: string;
  private viewer: string;
  constructor(doc: Doc, auto: (d: Doc, o: object) => void, title: string, ref: string, viewer: string) {
    this.doc = doc; this.auto = auto; this.title = title; this.ref = ref; this.viewer = viewer;
  }

  get width() { return this.doc.internal.pageSize.getWidth(); }
  get height() { return this.doc.internal.pageSize.getHeight(); }

  async header() {
    const d = this.doc;
    const img = await logoData();
    if (img) d.addImage(img, 'PNG', M, 13, 13, 13);
    const x = img ? M + 16 : M;
    d.setFont('helvetica', 'bold'); d.setFontSize(12.5); d.setTextColor(...GREEN); d.text('PESARA LIMITED', x, 18.5);
    d.setFont('helvetica', 'normal'); d.setFontSize(8); d.setTextColor(...MUTED);
    d.text('Stock for your shop at a fixed price. No interest.', x, 22.5);
    d.text('Nairobi, Kenya  ·  pesara.ke', x, 26);
    d.setFont('helvetica', 'bold'); d.setFontSize(15); d.setTextColor(...INK);
    d.text(this.title, this.width - M, 19, { align: 'right' });
    d.setFont('helvetica', 'normal'); d.setFontSize(8); d.setTextColor(...MUTED);
    d.text(this.ref, this.width - M, 23.5, { align: 'right' });
    d.text(`Issued ${today()}`, this.width - M, 27, { align: 'right' });
    d.setDrawColor(...GOLD); d.setLineWidth(0.8); d.line(M, 31, this.width - M, 31);
    this.y = 39;
  }

  space(need: number) {
    if (this.y + need > this.height - 22) { this.doc.addPage(); this.y = 22; }
  }

  heading(text: string) {
    this.space(14);
    const d = this.doc;
    d.setFont('helvetica', 'bold'); d.setFontSize(10); d.setTextColor(...GREEN);
    d.text(text.toUpperCase(), M, this.y);
    d.setDrawColor(220, 226, 223); d.setLineWidth(0.2); d.line(M, this.y + 1.8, this.width - M, this.y + 1.8);
    this.y += 7;
  }

  /** Label and value pairs in two columns. */
  pairs(rows: [string, string][]) {
    const d = this.doc;
    const col = (this.width - 2 * M) / 2;
    const half = Math.ceil(rows.length / 2);
    rows.forEach(([k, v], i) => {
      const x = M + (i < half ? 0 : col + 4);
      const y = this.y + (i % half) * 5.4;
      d.setFont('helvetica', 'normal'); d.setFontSize(8.5); d.setTextColor(...MUTED); d.text(k, x, y);
      d.setFont('helvetica', 'bold'); d.setTextColor(...INK); d.text(v || '—', x + 32, y, { maxWidth: col - 36 });
    });
    this.y += half * 5.4 + 2.5;
  }

  table(head: string[], body: Cell[][], opts: { foot?: Cell[]; right?: number[]; widths?: Record<number, number>; small?: boolean } = {}) {
    const right = opts.right ?? head.map((_, i) => i).filter((i) => i > 0);
    const styles: Record<number, object> = {};
    head.forEach((_, i) => { styles[i] = { halign: right.includes(i) ? 'right' : 'left', ...(opts.widths?.[i] ? { cellWidth: opts.widths[i] } : {}) }; });
    this.auto(this.doc, {
      startY: this.y, margin: { left: M, right: M, top: 22, bottom: 22 },
      head: [head], body, foot: opts.foot ? [opts.foot] : undefined, showFoot: 'lastPage',
      theme: 'plain',
      styles: { font: 'helvetica', fontSize: opts.small ? 7.6 : 8.6, cellPadding: { top: 1.7, bottom: 1.7, left: 2.2, right: 2.2 }, textColor: INK, lineColor: [225, 230, 227], lineWidth: { bottom: 0.15 } },
      headStyles: { fillColor: GREEN, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: opts.small ? 7.6 : 8.4 },
      footStyles: { fillColor: [255, 255, 255], textColor: INK, fontStyle: 'bold', lineColor: INK, lineWidth: { top: 0.5 } },
      alternateRowStyles: { fillColor: ZEBRA },
      columnStyles: styles,
      didParseCell: (c: { section: string; column: { index: number }; cell: { styles: { halign: string } } }) => {
        if (c.section !== 'body') c.cell.styles.halign = right.includes(c.column.index) ? 'right' : 'left';
      },
    });
    this.y = (this.doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  }

  /** A highlighted total, e.g. take-home pay or balance outstanding. */
  total(label: string, value: string, note?: string) {
    this.space(22);
    const d = this.doc;
    const w = this.width - 2 * M;
    d.setFillColor(...GREEN); d.roundedRect(M, this.y, w, note ? 17 : 13, 2, 2, 'F');
    d.setFont('helvetica', 'normal'); d.setFontSize(9); d.setTextColor(255, 255, 255); d.text(label, M + 5, this.y + 8.2);
    d.setFont('helvetica', 'bold'); d.setFontSize(14); d.setTextColor(...GOLD); d.text(value, M + w - 5, this.y + 8.8, { align: 'right' });
    if (note) { d.setFont('helvetica', 'normal'); d.setFontSize(7.5); d.setTextColor(220, 230, 226); d.text(note, M + 5, this.y + 13.6); }
    this.y += (note ? 17 : 13) + 5;
  }

  note(text: string) {
    const d = this.doc;
    d.setFont('helvetica', 'normal'); d.setFontSize(8); d.setTextColor(...MUTED);
    const lines = d.splitTextToSize(text, this.width - 2 * M) as string[];
    this.space(lines.length * 4 + 2);
    d.text(lines, M, this.y);
    this.y += lines.length * 4 + 3;
  }

  /**
   * The Pesara stamp: a round rubber-stamp mark in green ink, tilted a little as if pressed by hand.
   * Outer ring "PESARA LIMITED" over "NAIROBI, KENYA", a status in the middle (PAID, ISSUED, APPROVED...),
   * the date under it and a short check code tied to this document.
   */
  stamp(status: string, code: string, note?: string) {
    const d = this.doc;
    const R = 17.5; // outer radius, mm
    // The note, if any, sits to the left of the stamp so the stamp never needs a page of its own.
    let noteLines: string[] = [];
    if (note) {
      d.setFont('helvetica', 'normal'); d.setFontSize(8);
      noteLines = d.splitTextToSize(note, this.width - 2 * M - 2 * R - 10) as string[];
    }
    const need = Math.max(2 * R + 2, noteLines.length * 4 + 2);
    if (this.y + need > this.height - 15) { d.addPage(); this.y = 24; }
    if (noteLines.length) { d.setTextColor(...MUTED); d.text(noteLines, M, this.y + 4); }
    const cx = this.width - M - R - 2;
    const cy = this.y + R;
    const tilt = -11;
    const rad = (deg: number) => (deg * Math.PI) / 180;
    const at = (r: number, deg: number) => ({ x: cx + r * Math.cos(rad(deg + tilt)), y: cy - r * Math.sin(rad(deg + tilt)) });
    const INKC: [number, number, number] = [16, 78, 70];
    const G = (d as unknown as { GState: new (o: object) => unknown }).GState;
    d.saveGraphicsState();
    if (G) (d as unknown as { setGState: (g: unknown) => void }).setGState(new G({ opacity: 0.86 }));
    d.setDrawColor(...INKC); d.setTextColor(...INKC); d.setFillColor(...INKC);
    d.setLineWidth(1.1); d.circle(cx, cy, R, 'S');
    d.setLineWidth(0.35); d.circle(cx, cy, R - 1.9, 'S');
    d.setLineWidth(0.35); d.circle(cx, cy, R - 7.6, 'S');

    const arc = (text: string, r: number, top: boolean) => {
      d.setFont('helvetica', 'bold'); d.setFontSize(7);
      const gap = 0.5;
      const widths = [...text].map((ch) => d.getTextWidth(ch));
      const len = widths.reduce((a, w) => a + w, 0) + gap * (text.length - 1);
      const span = (len / r) * (180 / Math.PI);
      let off = 0;
      [...text].forEach((ch, i) => {
        const w = widths[i];
        const mid = top ? 90 + span / 2 - ((off + w / 2) / r) * (180 / Math.PI) : 270 - span / 2 + ((off + w / 2) / r) * (180 / Math.PI);
        const p = at(r, mid);
        const th = rad(mid + tilt);
        // move from the letter's centre back to its baseline start, along the direction of reading
        const tx = top ? Math.sin(th) : -Math.sin(th);
        const ty = top ? Math.cos(th) : -Math.cos(th);
        d.text(ch, p.x - (w / 2) * tx, p.y - (w / 2) * ty, { angle: top ? mid + tilt - 90 : mid + tilt + 90 });
        off += w + gap;
      });
    };
    arc('PESARA LIMITED', R - 5.6, true);
    arc('NAIROBI  KENYA', R - 3.6, false);
    for (const deg of [0, 180]) { const p = at(R - 4.6, deg); d.circle(p.x, p.y, 0.55, 'F'); }

    const line = (text: string, dy: number, size: number, bold = true) => {
      d.setFont('helvetica', bold ? 'bold' : 'normal'); d.setFontSize(size);
      const w = d.getTextWidth(text);
      const th = rad(tilt);
      // centre the line on the stamp, then rotate its offset with the stamp
      const ox = -w / 2, oy = dy;
      const x = cx + ox * Math.cos(th) + oy * Math.sin(th);
      const y = cy - ox * Math.sin(th) + oy * Math.cos(th);
      d.text(text, x, y, { angle: tilt });
    };
    const fit = status.length > 8 ? 7.6 : 9.6;
    line(status, -0.9, fit);
    const th = rad(tilt);
    const bar = (dy: number) => {
      const a = { x: cx - 7.4 * Math.cos(th) + dy * Math.sin(th), y: cy + 7.4 * Math.sin(th) + dy * Math.cos(th) };
      const b = { x: cx + 7.4 * Math.cos(th) + dy * Math.sin(th), y: cy - 7.4 * Math.sin(th) + dy * Math.cos(th) };
      d.setLineWidth(0.3); d.line(a.x, a.y, b.x, b.y);
    };
    bar(-4.6); bar(1.4);
    line(today().toUpperCase(), 4.2, 5.6);
    line(code, 6.5, 4.2, false);
    d.restoreGraphicsState();
    this.y += need + 4;
  }

  finish(file: string) {
    const d = this.doc;
    const n = d.getNumberOfPages();
    for (let p = 1; p <= n; p++) {
      d.setPage(p);
      d.setDrawColor(225, 230, 227); d.setLineWidth(0.2); d.line(M, this.height - 15, this.width - M, this.height - 15);
      d.setFont('helvetica', 'normal'); d.setFontSize(7); d.setTextColor(...MUTED);
      d.text('Pesara Limited  ·  Computer-generated document, valid without a signature.', M, this.height - 10.5);
      d.text(`${this.viewer ? `Copy for ${this.viewer}, ` : ''}${now()}`, M, this.height - 7);
      d.text(`Page ${p} of ${n}`, this.width - M, this.height - 10.5, { align: 'right' });
    }
    d.save(file);
  }
}

async function start(title: string, ref: string, landscape = false) {
  if (Platform.OS !== 'web') throw new Error('Downloads work in the browser at app.pesara.ke.');
  const [{ jsPDF }, { default: autoTable }, { data: s }] = await Promise.all([import('jspdf'), import('jspdf-autotable'), supabase.auth.getSession()]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: landscape ? 'landscape' : 'portrait' });
  doc.setProperties({ title: `Pesara ${title} ${ref}`, author: 'Pesara Limited', creator: 'Pesara' });
  const viewer = masked(s.session?.user.phone?.replace(/^\+/, ''));
  const sh = new Sheet(doc, autoTable as never, title, ref, viewer);
  await sh.header();
  return sh;
}

// ------------------------------------------------------------------ month by month
export async function downloadMonthlyReport(months: number) {
  const { loadMonthly, sections, columnHeads, changeHead, comparedMonths, officerLines, OFFICER_HEAD, monthLabel } = await import('./monthly');
  const r = await loadMonthly(months);
  const ref = `MONTHLY-${r.as_of.slice(0, 7)}`;
  const sh = await start('Month-by-month report', ref, true);
  const heads = columnHeads(r);
  const running = r.months.find((m) => m.running);
  sh.note(`Each month side by side. "Change" compares ${changeHead(r)}${comparedMonths(r).partial ? '' : ', the last two full months'}.` +
    (running ? ` * ${monthLabel(running.month, false)} is still running: ${running.days} day${running.days === 1 ? '' : 's'} so far.` : ''));
  for (const s of sections(r)) {
    sh.heading(s.title);
    sh.table(['', ...heads, 'Change'], s.lines.map((l) => [l.label, ...l.values, l.change]), { small: heads.length > 6, widths: { 0: 56 } });
  }
  if (r.officers.length) {
    sh.heading('Field officers');
    for (const o of r.officers) {
      sh.space(30);
      sh.note(o.name ?? phone0(o.phone));
      sh.table(OFFICER_HEAD, officerLines(o).map((l) => l.cells), { small: true });
    }
    sh.note('Joined: members the officer registered. Bought: stock paid for (KSh). On due: share of payments due that month that has been paid. Overdue: unpaid at month end (KSh).');
  }
  sh.stamp('CONFIDENTIAL', checkCode(ref), 'Figures come straight from Pesara’s records and books. For Pesara management only.');
  sh.finish(`Pesara month-by-month report ${r.as_of}.pdf`);
}

// ------------------------------------------------------------------ day report
export async function downloadDayReport(day: string | null) {
  const { loadDayReport, dayTotals } = await import('./day-report');
  const r = await loadDayReport(day);
  const t = dayTotals(r);
  const ref = `DAY-${r.day}`;
  const sh = await start('Day report', ref);
  sh.pairs([
    ['Day', formatDate(r.day)], ['Paid out', `KSh ${amt(t.stock)} · ${r.payouts.length} orders`],
    ['Fees and deposits', `KSh ${amt(t.fees)}`], ['Weekly repayments', `KSh ${amt(t.repaid)}`],
    ['New members', String(r.new_members.length)], ['Agreements signed', String(r.signed_today)],
  ]);
  if (r.payouts.length) {
    sh.heading('Paid out');
    sh.table(['Time', 'Client', 'Officer', 'Order', 'Payout', 'Stock', 'Price', 'Signed'],
      r.payouts.map((p) => [p.at, p.name ?? '—', p.officer ?? '—', p.ref, p.payout_ref ?? '—', amt(p.stock_minor), amt(p.price_minor), p.signed ? 'Yes' : 'No']),
      { small: true, right: [5, 6], foot: ['', 'Total', '', '', '', amt(t.stock), amt(t.price), ''] });
  }
  if (r.fees.length) {
    sh.heading('Fees and deposits recorded');
    sh.table(['Client', 'For', 'Reference', 'KSh'], r.fees.map((f) => [f.name ?? '—', f.kind, f.reference, amt(f.amount_minor)]), { right: [3], foot: ['Total', '', '', amt(t.fees)] });
  }
  if (r.repayments.length) {
    sh.heading('Weekly repayments');
    sh.table(['Client', 'Order', 'Reference', 'KSh'], r.repayments.map((p) => [p.name ?? '—', p.ref, p.reference, amt(p.amount_minor)]), { right: [3], foot: ['Total', '', '', amt(t.repaid)] });
  }
  if (r.collections.length) {
    sh.heading('Officer collections');
    sh.table(['Officer', 'M-Pesa', 'Status', 'KSh'], r.collections.map((c) => [c.officer, c.mpesa_ref, c.status, amt(c.amount_minor)]), { right: [3] });
  }
  sh.heading('Still to do');
  sh.table(['Item', 'Detail'], [
    ['Orders waiting for approval', String(r.waiting_approval)],
    ['Paid out, agreement not signed', r.unsigned_paid_out.length ? `${r.unsigned_paid_out.length}: ${r.unsigned_paid_out.map((u) => u.name).join(', ')}` : 'None'],
    ['Registration owed', r.registration_owed.length ? `${r.registration_owed.map((u) => u.name).join(', ')} (KSh ${amt(r.registration_owed.reduce((a, x) => a + Number(x.amount_minor), 0))})` : 'None'],
    ['Due the next day', `KSh ${amt(r.due_next_day.amount_minor)} (${r.due_next_day.n} payments)`],
    ['Late now', r.overdue.members ? `${r.overdue.members} members, KSh ${amt(r.overdue.amount_minor)}` : 'Nobody'],
  ], { right: [], widths: { 0: 60 } });
  sh.heading('Money position at the end of the day');
  sh.table(['Item', 'KSh'], [
    ['Members owe Pesara', amt(r.position.owed_by_members_minor)], ['Open orders', String(r.position.open_orders)],
    ['Pesara owes staff (paid personally)', amt(r.position.owed_to_staff_minor)], ['KCB (per books)', amt(r.position.kcb_minor)],
    ['M-Pesa and SMS charges this day', amt(r.position.charges_today_minor)],
  ]);
  sh.stamp('CONFIDENTIAL', checkCode(ref), 'From Pesara’s records and books. For Pesara management only.');
  sh.finish(`Pesara day report ${r.day}.pdf`);
}

// ------------------------------------------------------------------ investor statement
export async function downloadInvestorStatement(investorId: string | null) {
  const { loadInvestorView, headline, monthName, MOVEMENT, pct, ratio } = await import('./investor');
  const v = await loadInvestorView(investorId);
  const a = v.account;
  if (!a) throw new Error('There is no investor account to print.');
  const ref = `INV-${a.id.slice(0, 8).toUpperCase()}-${v.as_of.slice(0, 7)}`;
  const sh = await start('Investor statement', ref);
  sh.pairs([
    ['Investor', a.name], ['Phone', phone0(a.phone)],
    ['Agreement', a.agreement_ref ?? 'Mudaraba'], ['Profit share', `${Number(a.profit_share_pct)}% to the investor`],
    ['Investing since', a.since ? formatDate(a.since) : '—'], ['As of', formatDate(v.as_of)],
  ]);
  sh.total('Capital now', `KSh ${amt(a.capital_minor)}`, `Profit earned KSh ${amt(a.profit_minor)}; paid KSh ${amt(a.profit_paid_minor)}; owed KSh ${amt(Number(a.profit_minor) - Number(a.profit_paid_minor))}`);
  sh.heading('Your account');
  sh.table(['Item', 'KSh'], [
    ['Capital paid in', amt(a.capital_in_minor)], ['Capital returned', amt(a.capital_out_minor)], ['Write-offs borne', amt(a.losses_minor)],
    ['Capital now', amt(a.capital_minor)], ['Profit earned', amt(a.profit_minor)], ['Profit paid', amt(a.profit_paid_minor)],
  ]);
  if (a.allocations.length) {
    sh.heading('Profit by month');
    sh.table(['Month', 'Your capital', 'Money out on orders', 'Your share', 'Pool profit', 'Your profit', 'Write-offs'],
      a.allocations.map((x) => [monthName(x.period), amt(x.capital_minor), amt(x.book_minor), pct(Number(x.portion), 1), amt(x.pool_profit_minor), amt(x.profit_minor), amt(x.loss_minor)]),
      { small: true, foot: ['Total', '', '', '', '', amt(a.allocations.reduce((s, x) => s + Number(x.profit_minor), 0)), amt(a.allocations.reduce((s, x) => s + Number(x.loss_minor), 0))] });
  }
  if (a.movements.length) {
    sh.heading('Money in and out');
    sh.table(['Date', 'What', 'Reference', 'KSh'], a.movements.map((m) => [formatDate(m.date), MOVEMENT[m.kind], m.reference, amt(m.amount_minor)]), { right: [3] });
  }
  sh.heading('How the stock book is doing');
  sh.table(['Measure', 'Value', 'What it means'], [
    ...headline(v).map((h) => [h.label, h.value, h.note]),
    ['Late 7+ days', pct(ratio(v.risk.par7_minor, v.portfolio.outstanding_minor), 1), `KSh ${amt(v.risk.par7_minor)} on orders with a payment 7+ days late`],
    ['Orders funded', String(v.portfolio.orders), `${v.portfolio.members} members; ${v.portfolio.repeat_members} came back for more`],
    ['Still owed to Pesara', `KSh ${amt(v.portfolio.outstanding_minor)}`, `Money out on orders at cost: KSh ${amt(v.pool.book_minor)}`],
  ], { right: [1], widths: { 0: 40, 1: 26 }, small: true });
  if (v.vintages.length) {
    sh.heading('By the month the stock was bought');
    sh.table(['Month', 'Orders', 'Bought', 'Agreed', 'Repaid', 'In default', 'Written off'],
      v.vintages.map((x) => [monthName(x.month), x.orders, amt(x.disbursed_minor), amt(x.financed_minor), pct(ratio(x.repaid_minor, x.financed_minor)), `${x.late30_orders} · ${amt(x.defaulted_minor)}`, amt(x.written_off_minor)]),
      { small: true });
  }
  sh.note(`Mudaraba: your capital funds a share of the money out on Pesara stock orders. Each month you receive ${Number(a.profit_share_pct)}% of the stock profit Pesara earned on your share; Pesara keeps the rest as manager. Profit is not guaranteed, and write-offs come off capital in the same share. An order is in default when a payment is more than ${v.risk.default_days} days late or it is written off. Figures show totals only; no member is named.`);
  sh.stamp('ISSUED', checkCode(ref), 'Prepared from Pesara’s books. Questions about this statement: Pesara administration.');
  sh.finish(`Pesara investor statement ${a.name} ${v.as_of}.pdf`);
}

// ------------------------------------------------------------------ payslip
type Slip = {
  id: string; period: string; employee_id: string; days_worked: number; days_in_month: number; basic_minor: number; allowance_minor: number;
  gross_minor: number; nssf_minor: number; shif_minor: number; ahl_minor: number; taxable_minor: number; tax_minor: number; relief_minor: number;
  paye_minor: number; deductions: { label: string; amount_minor: number }[]; deductions_minor: number; net_minor: number;
  employer_nssf_minor: number; employer_ahl_minor: number; nita_minor: number; unpaid_leave_days: number; pay_basis: string;
};
type Emp = { full_name: string; job_title: string; phone: string; national_id: string | null; kra_pin: string | null; nssf_no: string | null;
  sha_no: string | null; pay_method: string; start_date: string };

export async function downloadPayslip(slipId: string) {
  const { data: s, error } = await supabase.from('payslips').select('*').eq('id', slipId).single();
  if (error || !s) throw new Error('Payslip not found.');
  const slip = s as Slip;
  const [{ data: e }, { data: due }] = await Promise.all([
    supabase.from('employees').select('full_name, job_title, phone, national_id, kra_pin, nssf_no, sha_no, pay_method, start_date').eq('id', slip.employee_id).single(),
    supabase.rpc('payroll_pay_date', { p_period: slip.period }),
  ]);
  const emp = e as Emp;
  const ref = `PAYSLIP-${slip.period.slice(0, 7).replace('-', '')}-${slip.id.slice(0, 6).toUpperCase()}`;
  const sh = await start('Payslip', ref);
  sh.heading('Employee');
  sh.pairs([
    ['Name', emp.full_name], ['Job title', emp.job_title], ['Phone', phone0(emp.phone)], ['ID number', emp.national_id ?? ''],
    ['KRA PIN', emp.kra_pin ?? ''], ['NSSF number', emp.nssf_no ?? ''], ['SHA number', emp.sha_no ?? ''], ['Start date', formatDate(emp.start_date)],
  ]);
  sh.heading('Pay period');
  sh.pairs([
    ['Month', month(slip.period)], ['Days paid', `${slip.days_worked} of ${slip.days_in_month}${slip.unpaid_leave_days ? ` (${slip.unpaid_leave_days} unpaid leave)` : ''}`],
    ['Pay date', due ? formatDate(String(due)) : ''], ['Paid by', emp.pay_method === 'bank' ? 'Bank transfer' : 'M-Pesa'],
  ]);
  const stipend = slip.pay_basis === 'stipend';
  sh.heading(stipend ? 'Stipend' : 'Earnings');
  sh.table(['Item', 'KSh'], [
    [stipend ? 'Stipend' : 'Basic pay', amt(slip.basic_minor)],
    ...(Number(slip.allowance_minor) ? [['Allowances (transport and airtime)', amt(slip.allowance_minor)]] : []),
  ], { foot: ['Gross pay', amt(slip.gross_minor)] });
  if (!stipend) {
    sh.heading('Deductions');
    sh.table(['Item', 'KSh'], [
      ['NSSF (6% of pensionable pay)', amt(slip.nssf_minor)],
      ['SHIF (2.75%)', amt(slip.shif_minor)],
      ['Affordable Housing Levy (1.5%)', amt(slip.ahl_minor)],
      [`PAYE: tax ${amt(slip.tax_minor)} on taxable pay ${amt(slip.taxable_minor)}, less relief ${amt(slip.relief_minor)}`, amt(slip.paye_minor)],
      ...slip.deductions.map((x) => [x.label, amt(x.amount_minor)] as Cell[]),
    ], { foot: ['Total deductions', amt(Number(slip.nssf_minor) + Number(slip.shif_minor) + Number(slip.ahl_minor) + Number(slip.paye_minor) + Number(slip.deductions_minor))] });
  } else if (slip.deductions.length) {
    sh.heading('Deductions');
    sh.table(['Item', 'KSh'], slip.deductions.map((x) => [x.label, amt(x.amount_minor)]), { foot: ['Total deductions', amt(slip.deductions_minor)] });
  }
  sh.total('Take-home pay', `KSh ${amt(slip.net_minor)}`, stipend ? 'Stipend paid in full. No statutory deductions are taken by Pesara.' : undefined);
  if (!stipend) {
    sh.heading('Paid by Pesara on top of your pay');
    sh.table(['Item', 'KSh'], [
      ['NSSF, employer share', amt(slip.employer_nssf_minor)],
      ['Affordable Housing Levy, employer share', amt(slip.employer_ahl_minor)],
      ['NITA industrial training levy', amt(slip.nita_minor)],
    ]);
  }
  sh.stamp('ISSUED', checkCode(ref), 'Statutory rates for 2026: PAYE bands with KSh 2,400 personal relief; NSSF 6% up to KSh 108,000 (Year 4); SHIF 2.75%, at least KSh 300; Housing Levy 1.5%. NSSF, SHIF and the Housing Levy are taken off before PAYE. Questions about this payslip: speak to Pesara administration.');
  sh.finish(`Pesara payslip ${month(slip.period)} ${emp.full_name}.pdf`);
}

// ------------------------------------------------------------------ payroll report
export async function downloadPayrollReport(runId: string) {
  const [{ data: r }, { data: s }] = await Promise.all([
    supabase.from('payroll_runs').select('*').eq('id', runId).single(),
    supabase.from('payslips').select('*').eq('run_id', runId),
  ]);
  if (!r) throw new Error('Payroll not found.');
  const run = r as { period: string; status: string; paid_ref: string | null; paid_at: string | null; paid_from: string | null };
  const slips = (s as Slip[]) ?? [];
  const { data: es } = await supabase.from('employees').select('id, full_name').in('id', slips.map((x) => x.employee_id));
  const name = (id: string) => (es as { id: string; full_name: string }[] | null)?.find((x) => x.id === id)?.full_name ?? 'Staff';
  const { data: due } = await supabase.rpc('payroll_pay_date', { p_period: run.period });
  const sum = (k: keyof Slip) => slips.reduce((a, x) => a + Number(x[k] as number), 0);
  const sh = await start('Payroll report', `PAYROLL-${run.period.slice(0, 7).replace('-', '')}`, true);
  sh.pairs([
    ['Month', month(run.period)], ['Status', run.status === 'paid' ? `Paid ${formatDate(run.paid_at)}` : run.status === 'approved' ? 'Approved, not yet paid' : 'Draft'],
    ['Pay date', due ? formatDate(String(due)) : ''], ['Reference', run.paid_ref ?? ''],
    ['Staff paid', String(slips.length)], ['Paid from', run.paid_from === 'kcb' ? 'Pesara KCB' : run.paid_from === 'staff' ? "Owner's M-Pesa" : ''],
  ]);
  sh.heading('Payslips');
  const rows = [...slips].sort((a, b) => name(a.employee_id).localeCompare(name(b.employee_id)));
  sh.table(['Staff', 'Days', 'Gross', 'NSSF', 'SHIF', 'Housing levy', 'PAYE', 'Other', 'Take-home'],
    rows.map((x) => [name(x.employee_id), `${x.days_worked}/${x.days_in_month}`, amt(x.gross_minor), amt(x.nssf_minor), amt(x.shif_minor), amt(x.ahl_minor), amt(x.paye_minor), amt(x.deductions_minor), amt(x.net_minor)]),
    { foot: ['Total', '', amt(sum('gross_minor')), amt(sum('nssf_minor')), amt(sum('shif_minor')), amt(sum('ahl_minor')), amt(sum('paye_minor')), amt(sum('deductions_minor')), amt(sum('net_minor'))] });
  const p = new Date(run.period.slice(0, 10) + 'T00:00:00');
  const ninth = new Date(p.getFullYear(), p.getMonth() + 1, 9).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' });
  sh.heading(`Pay to the government by ${ninth}`);
  const statutory: Cell[][] = [
    ['PAYE', 'KRA iTax', amt(sum('paye_minor'))],
    ['Affordable Housing Levy (both shares)', 'KRA iTax', amt(sum('ahl_minor') + sum('employer_ahl_minor'))],
    ['NSSF (both shares)', 'NSSF portal', amt(sum('nssf_minor') + sum('employer_nssf_minor'))],
    ['SHIF', 'SHA portal', amt(sum('shif_minor'))],
    ['NITA levy', 'NITA', amt(sum('nita_minor'))],
  ];
  sh.table(['Item', 'Pay through', 'KSh'], statutory, { right: [2], foot: ['Total', '', amt(sum('paye_minor') + sum('ahl_minor') + sum('employer_ahl_minor') + sum('nssf_minor') + sum('employer_nssf_minor') + sum('shif_minor') + sum('nita_minor'))] });
  sh.heading('Cost to Pesara');
  sh.table(['Item', 'KSh'], [
    ['Gross pay', amt(sum('gross_minor'))],
    ['Employer NSSF', amt(sum('employer_nssf_minor'))],
    ['Employer housing levy', amt(sum('employer_ahl_minor'))],
    ['NITA', amt(sum('nita_minor'))],
  ], { foot: ['Total cost', amt(sum('gross_minor') + sum('employer_nssf_minor') + sum('employer_ahl_minor') + sum('nita_minor'))] });
  if (run.status === 'draft') sh.note('DRAFT: not yet approved. Figures can still change, so this copy is not stamped.');
  else sh.stamp(run.status === 'paid' ? 'PAID' : 'APPROVED', checkCode(`PAYROLL-${run.period}`), 'Prepared from the approved payroll in the Pesara app. Statutory amounts follow the 2026 rates.');
  sh.finish(`Pesara payroll ${month(run.period)}.pdf`);
}

// ------------------------------------------------------------------ order statement
export async function downloadStatement(requestId: string) {
  const [{ data: r }, { data: i }, { data: pays }] = await Promise.all([
    supabase.from('stock_requests').select('*').eq('id', requestId).single(),
    supabase.from('stock_instalments').select('*').eq('request_id', requestId).order('seq'),
    supabase.from('stock_payments').select('*').eq('request_id', requestId).order('received_at'),
  ]);
  if (!r) throw new Error('Order not found.');
  const req = r as { ref: string; member_id: string; supplier_name: string; items: { name: string; qty: number; unit_cost_minor: number }[]; status: string;
    cost_minor: number; markup_minor: number; deposit_minor: number; sale_price_minor: number; paid_minor: number; processing_fee_minor: number | null;
    instalment_count: number; frequency: string; created_at: string; supplier_paid_at: string | null; written_off_minor: number | null };
  const inst = (i as { seq: number; due_date: string; amount_minor: number; paid_minor: number }[]) ?? [];
  const payments = (pays as { received_at: string; method: string; reference: string; amount_minor: number }[]) ?? [];
  const { data: m } = await supabase.from('profiles').select('full_name, member_no, phone').eq('id', req.member_id).single();
  const mem = (m as { full_name: string | null; member_no: string | null; phone: string } | null);
  const balance = Number(req.sale_price_minor) - Number(req.paid_minor) - Number(req.written_off_minor ?? 0);
  const td = new Date().toISOString().slice(0, 10);
  const next = inst.find((x) => Number(x.paid_minor) < Number(x.amount_minor));

  const sh = await start('Statement of account', `${req.ref}  ·  ${mem?.member_no ?? ''}`);
  sh.heading('Member');
  sh.pairs([['Name', mem?.full_name ?? ''], ['Member number', mem?.member_no ?? ''], ['Phone', phone0(mem?.phone)], ['Statement date', today()]]);
  sh.heading('Order');
  sh.pairs([
    ['Order', req.ref], ['Ordered', formatDate(req.created_at.slice(0, 10))], ['Seller', req.supplier_name],
    ['Supplier paid', req.supplier_paid_at ? formatDate(req.supplier_paid_at.slice(0, 10)) : 'Not yet'],
    ['Payments', `${req.instalment_count} ${req.frequency ?? 'weekly'}`], ['Status', req.status.replace('_', ' ')],
  ]);
  sh.heading('Price');
  const goods = (req.items ?? []).map((x) => [`${x.name}${x.qty > 1 ? ` (${x.qty} x ${amt(x.unit_cost_minor)})` : ''}`, amt(x.qty * x.unit_cost_minor)] as Cell[]);
  sh.table(['Item', 'KSh'], [
    ...(goods.length ? goods : [['Cost of goods paid to the seller', amt(req.cost_minor)]]),
    ["Pesara's profit, fixed on day one", amt(req.markup_minor)],
    ...(Number(req.deposit_minor) ? [['Less deposit paid upfront', `-${amt(req.deposit_minor)}`]] : []),
  ], { foot: ['Price to pay in instalments', amt(req.sale_price_minor)] });
  if (inst.length) {
    sh.heading('Payment plan');
    sh.table(['#', 'Due date', 'Due', 'Paid', 'Status'],
      inst.map((x) => [x.seq, formatDate(x.due_date), amt(x.amount_minor), amt(x.paid_minor),
        Number(x.paid_minor) >= Number(x.amount_minor) ? 'Paid' : Number(x.paid_minor) > 0 ? 'Part paid' : x.due_date < td ? 'Overdue' : 'Due']),
      { right: [2, 3], widths: { 0: 12 }, foot: ['', 'Total', amt(inst.reduce((a, x) => a + Number(x.amount_minor), 0)), amt(inst.reduce((a, x) => a + Number(x.paid_minor), 0)), ''] });
  }
  if (payments.length) {
    sh.heading('Payments received');
    sh.table(['Date', 'Method', 'Reference', 'KSh'], payments.map((x) => [formatDate(x.received_at.slice(0, 10)), x.method, x.reference, amt(x.amount_minor)]),
      { right: [3], foot: ['Total', '', '', amt(payments.reduce((a, x) => a + Number(x.amount_minor), 0))] });
  }
  sh.total('Balance outstanding', `KSh ${amt(balance)}`, next ? `Next payment KSh ${amt(Number(next.amount_minor) - Number(next.paid_minor))} due ${formatDate(next.due_date)}. Pay to Paybill ${PAYBILL}, account ${PAY_ACCOUNT}.` : 'Fully paid. Thank you.');
  sh.stamp(balance <= 0 ? 'FULLY PAID' : 'ISSUED', checkCode(req.ref), 'The price was fixed when you accepted the offer. Pesara charges no interest and no late-payment penalties. If anything on this statement looks wrong, contact your field officer or Pesara administration.');
  sh.finish(`Pesara statement ${req.ref}.pdf`);
}

// ------------------------------------------------------------------ business report
type Mo = { month: string; income_minor: number; result_minor: number; lent_minor: number; orders: number; collected_minor: number };
export async function downloadBusinessReport() {
  const { data, error } = await supabase.rpc('business_health');
  if (error || !data) throw new Error('Could not build the report.');
  const h = data as {
    as_of: string; signals: { tone: string; title: string; detail: string }[]; this_month: Mo; last_month: Mo; months: Mo[]; projected_month_end_minor: number | null;
    breakeven: { monthly_cost_minor: number; earn_per_1000_minor: number | null; lend_needed_minor: number | null; orders_needed: number | null };
    risk: { outstanding_minor: number; par7_minor: number; par30_minor: number; collect_rate: number; due_so_far_minor: number; paid_so_far_minor: number };
    cash: { cash_minor: number; owed_to_staff_minor: number; receivable_minor: number; markup_to_earn_minor: number; forecast: { week_start: string; expected_minor: number }[] };
    costs: { name: string; monthly_minor: number; active: boolean }[];
  };
  const sh = await start('Business report', `REPORT-${h.as_of.slice(0, 10)}`);
  sh.heading('This month');
  sh.pairs([
    ['Income', `KSh ${amt(h.this_month.income_minor)}`], ['Result', `KSh ${amt(h.this_month.result_minor)}`],
    ['Lent', `KSh ${amt(h.this_month.lent_minor)}`], ['Orders', String(h.this_month.orders)],
    ['Collected', `KSh ${amt(h.this_month.collected_minor)}`], ['Month-end estimate', h.projected_month_end_minor == null ? 'From day 10' : `KSh ${amt(h.projected_month_end_minor)}`],
  ]);
  sh.heading('Month by month');
  sh.table(['Month', 'Orders', 'Lent', 'Income', 'Costs', 'Result'],
    h.months.map((m) => [month(m.month), m.orders, amt(m.lent_minor), amt(m.income_minor), amt(Number(m.income_minor) - Number(m.result_minor)), amt(m.result_minor)]),
    { foot: ['Total', h.months.reduce((a, m) => a + Number(m.orders), 0), amt(h.months.reduce((a, m) => a + Number(m.lent_minor), 0)),
      amt(h.months.reduce((a, m) => a + Number(m.income_minor), 0)), amt(h.months.reduce((a, m) => a + Number(m.income_minor) - Number(m.result_minor), 0)),
      amt(h.months.reduce((a, m) => a + Number(m.result_minor), 0))] });
  sh.heading('Money position');
  sh.table(['Item', 'KSh'], [
    ['Cash in KCB (per books)', amt(h.cash.cash_minor)],
    ['Owed to Pesara by members', amt(h.cash.receivable_minor)],
    ['Profit still to be earned on open orders', amt(h.cash.markup_to_earn_minor)],
    ['Pesara owes staff (paid personally)', amt(h.cash.owed_to_staff_minor)],
  ]);
  sh.heading('Repayments and risk');
  sh.table(['Item', 'Value'], [
    ['Outstanding on orders', `KSh ${amt(h.risk.outstanding_minor)}`],
    ['Due so far / paid so far', `KSh ${amt(h.risk.due_so_far_minor)} / KSh ${amt(h.risk.paid_so_far_minor)}`],
    ['Collection rate', `${Math.round(Number(h.risk.collect_rate))}%`],
    ['On orders 7+ days late', `KSh ${amt(h.risk.par7_minor)}`],
    ['On orders 30+ days late', `KSh ${amt(h.risk.par30_minor)}`],
  ]);
  sh.heading('Break-even');
  sh.table(['Item', 'Value'], [
    ['Running costs a month', `KSh ${amt(h.breakeven.monthly_cost_minor)}`],
    ['Earned per KSh 1,000 lent', h.breakeven.earn_per_1000_minor == null ? '—' : `KSh ${amt(h.breakeven.earn_per_1000_minor)}`],
    ['Lending needed a month to break even', h.breakeven.lend_needed_minor == null ? '—' : `KSh ${amt(h.breakeven.lend_needed_minor)}`],
    ['Orders needed a month', h.breakeven.orders_needed == null ? '—' : String(h.breakeven.orders_needed)],
  ]);
  if (h.cash.forecast?.length) {
    sh.heading('Cash expected, next 4 weeks');
    sh.table(['Week of', 'KSh'], h.cash.forecast.map((f) => [formatDate(f.week_start), amt(f.expected_minor)]),
      { foot: ['Total', amt(h.cash.forecast.reduce((a, f) => a + Number(f.expected_minor), 0))] });
  }
  if (h.signals.length) {
    sh.heading('What to look at');
    sh.table(['', 'Signal', 'Detail'], h.signals.map((s) => [s.tone === 'good' ? 'Good' : s.tone === 'bad' ? 'Act' : 'Watch', s.title, s.detail]),
      { right: [], widths: { 0: 16, 1: 52 }, small: true });
  }
  const active = h.costs.filter((c) => c.active);
  if (active.length) {
    sh.heading('Running costs');
    sh.table(['Cost', 'KSh a month'], active.map((c) => [c.name, amt(c.monthly_minor)]), { foot: ['Total', amt(active.reduce((a, c) => a + Number(c.monthly_minor), 0))] });
  }
  sh.stamp('CONFIDENTIAL', checkCode(`REPORT-${h.as_of}`), 'Figures come straight from Pesara’s books. Confidential: for Pesara management only.');
  sh.finish(`Pesara business report ${h.as_of.slice(0, 10)}.pdf`);
}

// ------------------------------------------------------------------ signed agreements
export async function downloadContract(c: { kind: string; status: string; body: string; signed_name: string | null; signed_at: string | null;
  phone_hint: string; body_sha256?: string | null; signature_sha256?: string | null }) {
  const title = c.kind === 'employment' ? 'Employment contract' : c.kind === 'guarantee' ? 'Guarantee' : 'Stock agreement';
  const ref = c.body.match(/\b(ST-[A-Z0-9]{8})\b/)?.[1] ?? c.body.match(/version\s+([a-z0-9-]+)/i)?.[1] ?? '';
  const sh = await start(title, ref);
  const d = sh.doc;
  d.setFont('times', 'normal'); d.setFontSize(10); d.setTextColor(...INK);
  for (const para of c.body.split('\n')) {
    const heading = /^[0-9]+\.\s|^[A-Z][A-Z ,—-]{6,}$/.test(para.trim());
    d.setFont('times', heading ? 'bold' : 'normal');
    const lines = (para.trim() ? d.splitTextToSize(para, sh.width - 2 * M) : ['']) as string[];
    for (const ln of lines) { sh.space(5); d.text(ln, M, sh.y); sh.y += 4.6; }
  }
  sh.y += 3;
  sh.heading('Signature');
  if (c.status === 'signed') {
    sh.pairs([
      ['Signed by', c.signed_name ?? ''], ['Signed on', c.signed_at ? new Date(c.signed_at).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' }) : ''],
      ['Method', `SMS code to ${c.phone_hint}`], ['Seal', (c.signature_sha256 ?? '').slice(0, 16)],
    ]);
    sh.stamp('SIGNED', `SEAL ${(c.signature_sha256 ?? '00000000').slice(0, 4).toUpperCase()}-${(c.signature_sha256 ?? '00000000').slice(4, 8).toUpperCase()}`,
      `Document fingerprint (SHA-256): ${c.body_sha256 ?? ''}. Signature fingerprint: ${c.signature_sha256 ?? ''}. Any change to the text above changes the fingerprint.`);
  } else {
    sh.note('Not yet signed. The Pesara stamp is added to the copy once it is signed.');
  }
  sh.finish(`Pesara ${title.toLowerCase()}${c.signed_name ? ' ' + c.signed_name : ''}.pdf`);
}

// ------------------------------------------------------------------ staff guides
// The guide text lives in the database (staff only) as simple markdown: ## sections, **bold** sub-heads,
// lists, - [ ] checklists, pipe tables, and [[FLOW]] for the stock-order diagram.
export async function downloadGuide(slug: string) {
  const { data, error } = await supabase.from('staff_guides').select('title, edition, body').eq('slug', slug).maybeSingle();
  if (error || !data) throw new Error('This guide is not available to you.');
  const g = data as { title: string; edition: string; body: string };
  const sh = await start(g.title, `${slug.toUpperCase()}  ·  ${g.edition}`);
  const d = sh.doc;
  const W = sh.width - 2 * M;
  const LH = 4.7, FS = 9.4;
  d.setFont('helvetica', 'normal'); d.setFontSize(10); d.setTextColor(...MUTED);
  d.text('Internal and confidential to Pesara staff.', M, sh.y - 1);
  sh.y += 6;

  const rich = (text: string, x: number, width: number) => {
    let lead = '', rest = text;
    const m = text.match(/^\*\*(.+?)\*\*\s*(.*)$/);
    if (m) { lead = m[1]; rest = m[2]; }
    rest = rest.replace(/\*\*/g, '');
    d.setFontSize(FS);
    let first = true;
    let cx = x;
    if (lead) {
      d.setFont('helvetica', 'bold'); d.setTextColor(...INK);
      sh.space(LH); d.text(lead, x, sh.y);
      cx = x + d.getTextWidth(lead) + 1.6;
    }
    d.setFont('helvetica', 'normal'); d.setTextColor(...INK);
    let line = '';
    const avail = () => (first && lead ? width - (cx - x) : width);
    const flush = () => {
      if (!line) return;
      if (!(first && lead)) sh.space(LH);
      d.text(line, first && lead ? cx : x, sh.y);
      sh.y += LH; first = false; line = '';
    };
    for (const w of rest.split(' ')) {
      const t = line ? line + ' ' + w : w;
      if (d.getTextWidth(t) > avail() && line) { flush(); line = w; } else line = t;
    }
    if (line) flush(); else if (lead) sh.y += LH;
  };

  const flow = () => {
    const steps = [['Asks for stock', '', 'Member + officer'], ['Offer at a', 'fixed price', 'Jamila (finance)'], ['Pays deposit,', 'signs in app', 'Member'],
      ['Pays the', 'supplier', 'Finance'], ['Receipt in,', 'weekly pay starts', 'Officer + you']];
    sh.space(34);
    const bw = 31.5, gap = (W - 5 * bw) / 4, y0 = sh.y, bh = 22;
    steps.forEach((s, i) => {
      const x = M + i * (bw + gap);
      if (i === 4) { d.setFillColor(231, 241, 238); d.setDrawColor(...GREEN); d.setLineWidth(0.6); d.roundedRect(x, y0, bw, bh, 2, 2, 'FD'); }
      else { d.setDrawColor(170, 182, 176); d.setLineWidth(0.3); d.roundedRect(x, y0, bw, bh, 2, 2, 'S'); }
      d.setFont('helvetica', 'bold'); d.setFontSize(8); d.setTextColor(...INK);
      d.text(s[0], x + bw / 2, y0 + 7, { align: 'center' });
      if (s[1]) d.text(s[1], x + bw / 2, y0 + 10.8, { align: 'center' });
      d.setFont('helvetica', 'normal'); d.setFontSize(7); d.setTextColor(...MUTED);
      d.text(s[2], x + bw / 2, y0 + 17.5, { align: 'center' });
      if (i < 4) {
        const ax = x + bw + 1, bx = x + bw + gap - 1, ay = y0 + bh / 2;
        d.setDrawColor(150, 160, 155); d.setLineWidth(0.3); d.line(ax, ay, bx - 1.2, ay);
        d.setFillColor(150, 160, 155); d.triangle(bx, ay, bx - 1.8, ay - 1.1, bx - 1.8, ay + 1.1, 'F');
      }
    });
    sh.y = y0 + bh + 5;
    d.setFont('helvetica', 'normal'); d.setFontSize(7.8); d.setTextColor(...MUTED);
    d.text('Finance prices and pays; officers and operations handle the member and the receipt. First weekly payment: 7 days after the supplier is paid.', M, sh.y);
    sh.y += 7;
  };

  const md = g.body.split('\n');
  let i = 0, firstSection = true;
  while (i < md.length) {
    const l = md[i];
    if (!l.trim()) { i++; continue; }
    if (l.startsWith('## ')) {
      if (!firstSection) sh.y += 3;
      firstSection = false;
      sh.space(26); sh.heading(l.slice(3)); i++; continue;
    }
    if (l.trim() === '[[FLOW]]') { flow(); i++; continue; }
    if (/^\*\*[^*]+\*\*$/.test(l.trim())) {
      sh.space(14);
      d.setFont('helvetica', 'bold'); d.setFontSize(9.6); d.setTextColor(...GREEN);
      d.text(l.trim().slice(2, -2), M, sh.y + 1); sh.y += 6.2; i++; continue;
    }
    if (l.startsWith('|')) {
      const rows: string[][] = [];
      while (i < md.length && md[i].startsWith('|')) {
        const cells = md[i].split('|').slice(1, -1).map((c) => c.trim());
        if (!cells.every((c) => /^-+$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      const right = head.map((_, c) => c).filter((c) => c > 0 && body.every((r) => /^[0-9,.%+ -]+$/.test(r[c] ?? '')));
      sh.space(20);
      sh.table(head, body, { right, small: head.length > 3 });
      continue;
    }
    if (/^(- \[ \] |- |\d+\. )/.test(l)) {
      while (i < md.length) {
        // A line indented under a numbered step is a sub-point of that step.
        const m = md[i].match(/^( *)(- \[ \] |- |(\d+)\. )(.*)$/);
        if (!m) break;
        const x = M + (m[1].length > 0 ? 6 : 0);
        sh.space(LH + 1);
        const y = sh.y;
        d.setTextColor(...GREEN); d.setDrawColor(...GREEN); d.setFillColor(...GREEN);
        if (m[2] === '- [ ] ') { d.setLineWidth(0.3); d.rect(x + 0.6, y - 2.9, 3, 3, 'S'); }
        else if (m[3]) { d.setFont('helvetica', 'bold'); d.setFontSize(FS); d.text(m[3] + '.', x + 0.4, y); }
        else d.circle(x + 1.6, y - 1.2, 0.7, 'F');
        rich(m[4], x + 6, W - 6 - (x - M));
        sh.y += 1.2;
        i++;
      }
      sh.y += 2;
      continue;
    }
    rich(l, M, W); sh.y += 2.2; i++;
  }
  sh.y += 2;
  sh.stamp('ISSUED', checkCode(`GUIDE-${slug}`), `${g.edition}. Internal to Pesara Limited: not for members, suppliers or anyone outside Pesara. Where the app and this guide differ, the app is right.`);
  sh.finish(`Pesara ${g.title}.pdf`);
}
