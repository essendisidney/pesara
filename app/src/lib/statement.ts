// Reads a KCB statement copied from Excel, a CSV export or the PDF (copy and paste the table).
// Finds the columns by their headings, so the column order does not matter.
export type StatementLine = { date: string; description: string; ref: string; in_minor: number; out_minor: number; balance_minor: number | null };
export type StatementRead = { lines: StatementLine[]; skipped: number; error: string | null };

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, '0');

export function readDate(raw: string): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})/);
  if (m) return valid(year(+m[3]), +m[2], +m[1]); // Kenyan statements are day first
  m = s.match(/^(\d{1,2})[-/. ]([A-Za-z]{3,4})[A-Za-z]*[-/. ,]+(\d{2,4})/);
  if (m && MONTHS[m[2].toLowerCase()]) return valid(year(+m[3]), MONTHS[m[2].toLowerCase()], +m[1]);
  return null;
}
const year = (y: number) => (y < 100 ? 2000 + y : y);
function valid(y: number, mo: number, d: number) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

// "12,500.00" -> 1250000; "(500.00)" or "-500" -> -50000; blank or "-" -> 0
export function readAmount(raw: string | undefined): number | null {
  if (raw == null) return 0;
  let s = raw.trim().replace(/KES|KSH|Ksh|\s/g, '');
  if (s === '' || s === '-' || s === '—') return 0;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.startsWith('-')) { neg = true; s = s.slice(1); }
  if (/(CR|DR)$/i.test(s)) { neg = /DR$/i.test(s); s = s.slice(0, -2); }
  s = s.replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const v = Math.round(parseFloat(s) * 100);
  return neg ? -v : v;
}

function splitRow(line: string, sep: string): string[] {
  if (sep === '\t') return line.split('\t');
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (c === sep && !q) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

const find = (h: string[], re: RegExp, not?: RegExp) => h.findIndex((x) => re.test(x) && !(not && not.test(x)));

export function readStatement(text: string): StatementRead {
  const rows = text.replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '');
  if (rows.length === 0) return { lines: [], skipped: 0, error: 'Paste the statement first.' };
  const sep = rows.some((r) => r.includes('\t')) ? '\t' : rows.some((r) => r.includes(';')) && !rows.some((r) => r.includes(',')) ? ';' : ',';
  // The heading row is the first one with a date column and a money column.
  let head = -1; let h: string[] = [];
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const cells = splitRow(rows[i], sep).map((c) => c.trim().toLowerCase());
    if (cells.some((c) => /date/.test(c)) && cells.some((c) => /debit|credit|withdraw|deposit|money|amount|paid/.test(c))) { head = i; h = cells; break; }
  }
  if (head < 0) return { lines: [], skipped: 0, error: 'Could not find the heading row (Date, Description, Debit, Credit, Balance). Copy the table with its headings.' };

  const cTxn = find(h, /transaction date|txn date|trans date|posting date/);
  const cDate = cTxn >= 0 ? cTxn : find(h, /date/, /value/) >= 0 ? find(h, /date/, /value/) : find(h, /date/);
  const cDesc = find(h, /narrat|descr|detail|particular|remark/);
  const cRef = find(h, /ref|cheque|chq/);
  const cOut = find(h, /debit|withdraw|money out|paid out|^dr$/);
  const cIn = find(h, /credit|deposit|money in|paid in|^cr$/);
  const cAmt = find(h, /^amount|amount$/);
  const cBal = find(h, /balance/);
  if (cDate < 0 || (cOut < 0 && cIn < 0 && cAmt < 0)) return { lines: [], skipped: 0, error: 'Need a date column and money in/out columns.' };

  const lines: StatementLine[] = [];
  let skipped = 0;
  for (const row of rows.slice(head + 1)) {
    const c = splitRow(row, sep).map((x) => x.trim());
    const date = readDate(c[cDate] ?? '');
    let inM = 0; let outM = 0;
    if (cIn >= 0 || cOut >= 0) {
      const a = cIn >= 0 ? readAmount(c[cIn]) : 0;
      const b = cOut >= 0 ? readAmount(c[cOut]) : 0;
      if (a == null || b == null) { skipped++; continue; }
      inM = Math.abs(a); outM = Math.abs(b);
    } else {
      const a = readAmount(c[cAmt]);
      if (a == null) { skipped++; continue; }
      if (a >= 0) inM = a; else outM = -a;
    }
    // Opening/closing balance rows and blank lines have no money moving.
    if (!date || (inM > 0) === (outM > 0)) { skipped++; continue; }
    const bal = cBal >= 0 ? readAmount(c[cBal]) : null;
    lines.push({
      date, description: (cDesc >= 0 ? c[cDesc] : '') || '', ref: cRef >= 0 ? c[cRef] ?? '' : '',
      in_minor: inM, out_minor: outM, balance_minor: bal == null || (cBal >= 0 && (c[cBal] ?? '').trim() === '') ? null : bal,
    });
  }
  return { lines, skipped, error: lines.length ? null : 'No money lines found under the headings.' };
}
