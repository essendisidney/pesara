import { nextPaymentMinor } from './schedule.ts';
import type { Instalment, StockRequest } from './types';

export type Summary = {
  owedMinor: number;
  paidMinor: number;
  totalMinor: number;
  next: { amountMinor: number; dueDate: string; requestId: string; overdue: boolean } | null;
};

export function summarise(
  requests: StockRequest[],
  instalments: (Instalment & { request_id: string })[],
  today: string,
): Summary {
  const repaying = requests.filter((r) => r.status === 'supplier_paid' || r.status === 'delivered');
  const totalMinor = repaying.reduce((s, r) => s + (r.sale_price_minor ?? 0), 0);
  const paidMinor = repaying.reduce((s, r) => s + r.paid_minor, 0);
  let next: Summary['next'] = null;
  for (const r of repaying) {
    const own = instalments.filter((i) => i.request_id === r.id);
    const firstOpen = own.find((i) => i.paid_minor < i.amount_minor);
    if (!firstOpen) continue;
    const candidate = {
      amountMinor: nextPaymentMinor(own, today),
      dueDate: firstOpen.due_date,
      requestId: r.id,
      overdue: firstOpen.due_date < today,
    };
    if (!next || candidate.dueDate < next.dueDate) next = candidate;
  }
  return { owedMinor: totalMinor - paidMinor, paidMinor, totalMinor, next };
}
