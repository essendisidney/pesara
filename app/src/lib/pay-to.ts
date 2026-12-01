import { useEffect, useState } from 'react';

import { supabase } from './supabase';

// Where members and officers pay Pesara. The live numbers come from payment_settings (admins change them
// under Settings); these are the fallback while that loads, and what the PDFs print.
export const PAYBILL = '522533';
export const PAY_ACCOUNT = '8170860';
export const PAY_NAME = 'PESARA LIMITED';

export type PayTo = { paybill: string; account: string; name: string; text: string };

const make = (paybill: string, account: string, name: string): PayTo =>
  ({ paybill, account, name, text: `Paybill ${paybill}, Account ${account}` });

export const PAY_TO_DEFAULT = make(PAYBILL, PAY_ACCOUNT, PAY_NAME);
let cached: PayTo | null = null;

export function usePayTo(): PayTo {
  const [p, setP] = useState<PayTo>(cached ?? PAY_TO_DEFAULT);
  useEffect(() => {
    if (cached) return;
    supabase.from('payment_settings').select('paybill, account_no, account_name').single().then(({ data }) => {
      const s = data as { paybill: string; account_no: string | null; account_name: string | null } | null;
      if (s?.paybill && s.account_no) { cached = make(s.paybill, s.account_no, s.account_name ?? PAY_NAME); setP(cached); }
    });
  }, []);
  return p;
}
