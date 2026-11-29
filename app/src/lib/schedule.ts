import type { Instalment } from './types';

export type InstalmentState = 'paid' | 'part' | 'overdue' | 'due';

export function instalmentState(i: Instalment, today: string): InstalmentState {
  if (i.paid_minor >= i.amount_minor) return 'paid';
  if (i.due_date < today) return 'overdue';
  return i.paid_minor > 0 ? 'part' : 'due';
}

// What to ask for on the "pay next" button: everything overdue plus the next unpaid instalment.
export function nextPaymentMinor(instalments: Instalment[], today: string): number {
  let total = 0;
  for (const i of [...instalments].sort((a, b) => a.seq - b.seq)) {
    const left = i.amount_minor - i.paid_minor;
    if (left <= 0) continue;
    total += left;
    if (i.due_date >= today) break;
  }
  return total;
}
