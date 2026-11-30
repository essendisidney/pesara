import { useCallback, useState } from 'react';

import { supabase as defaultClient, type Client } from './supabase';

type Target = { fee_id: string } | { stock_request_id: string; amount_minor: number };

// Sends an M-Pesa payment request to the member's phone and waits (up to 90 s) for the result.
export function useMpesaPay(onDone?: () => void | Promise<void>, client: Client = defaultClient) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pay = useCallback(async (target: Target) => {
    setError(null);
    setMessage(null);
    setBusy(true);
    const { data, error: e } = await client.functions.invoke('mpesa-stk', { body: target });
    if (e || !data?.id) {
      setBusy(false);
      setError('We could not start the M-Pesa payment. Please try again.');
      return;
    }
    setMessage('Check your phone and enter your M-Pesa PIN.');
    for (let n = 0; n < 30; n++) {
      await new Promise((r) => setTimeout(r, 3000));
      const { data: m } = await client.from('mpesa_requests').select('status, result_desc').eq('id', data.id).single();
      if (m?.status === 'success') { setMessage('Payment received. Asante!'); break; }
      if (m?.status === 'failed') { setMessage(null); setError(m.result_desc ?? 'The payment did not go through.'); break; }
      if (n === 29) setMessage('Still waiting for M-Pesa. We will update this screen once it arrives.');
    }
    setBusy(false);
    await onDone?.();
  }, [onDone, client]);

  return { pay, busy, message, error };
}
