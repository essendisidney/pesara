// Spreadsheet cells from plain rows: bold header row, then values. Pure, so it can be tested.
export type Row = Record<string, string | number | boolean | null>;
export type Cell = { value: string | number | null; fontWeight?: 'bold'; type?: typeof String | typeof Number } | null;

/** One sheet's cells: a bold header row from the keys, then the values. Exported for tests. */
export function toSheet(rows: Row[]): Cell[][] {
  if (!rows.length) return [[{ value: 'No rows yet', fontWeight: 'bold' }]];
  const headers = Object.keys(rows[0]);
  return [
    headers.map((h) => ({ value: h, fontWeight: 'bold' as const })),
    ...rows.map((r) => headers.map((h) => {
      const v = r[h];
      if (v === null || v === undefined || v === '') return null;
      if (typeof v === 'number') return { value: v, type: Number };
      if (typeof v === 'boolean') return { value: v ? 'Yes' : 'No', type: String };
      return { value: String(v), type: String };
    })),
  ];
}

