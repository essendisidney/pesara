import { useCallback, useState } from 'react';

import { useAuth } from './auth';
import { todayIso } from './money';
import { summarise } from './financing-summary';
import { supabase } from './supabase';
import { OPEN_STATUSES, type FinancingProduct, type Instalment, type StockRequest } from './types';

export type { Summary } from './financing-summary';

// Everything the home, finance and activity tabs need, in one load.
export function useFinancing() {
  const { session } = useAuth();
  const [products, setProducts] = useState<FinancingProduct[]>([]);
  const [requests, setRequests] = useState<StockRequest[]>([]);
  const [instalments, setInstalments] = useState<Instalment[]>([]);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    if (!session) return;
    const [{ data: p }, { data: r }] = await Promise.all([
      supabase.from('financing_products').select('*').eq('active', true).order('sort'),
      supabase.from('stock_requests').select('*').eq('member_id', session.user.id).order('created_at', { ascending: false }),
    ]);
    const reqs = (r as StockRequest[]) ?? [];
    const repaying = reqs.filter((x) => x.status === 'supplier_paid' || x.status === 'delivered').map((x) => x.id);
    const { data: i } = repaying.length
      ? await supabase.from('stock_instalments').select('*').in('request_id', repaying).order('due_date')
      : { data: [] };
    setProducts((p as FinancingProduct[]) ?? []);
    setRequests(reqs);
    setInstalments(((i as (Instalment & { request_id: string })[]) ?? []));
    setLoaded(true);
  }, [session]);

  return { products, requests, instalments, loaded, reload, summary: summarise(requests, instalments as never, todayIso()) };
}

export function isOpen(r: StockRequest) {
  return OPEN_STATUSES.includes(r.status);
}
