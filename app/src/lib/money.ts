import { dateLocale } from './lang-state.ts';

// All money is handled as whole cents (minor units). M-Pesa works in whole shillings.
export function formatKsh(minor: number | null | undefined): string {
  if (minor == null) return '—';
  const shillings = minor / 100;
  return `KSh ${shillings.toLocaleString('en-KE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

// "1,500" or "1500" -> 150000. Returns null for anything that is not whole shillings.
export function shillingsToMinor(input: string): number | null {
  const clean = input.replace(/[,\s]/g, '').replace(/^ksh/i, '');
  if (!/^\d{1,9}$/.test(clean)) return null;
  return Number(clean) * 100;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
