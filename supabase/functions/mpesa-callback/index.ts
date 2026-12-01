// KCB BUNI (or Safaricom) calls this when an STK push finishes. Deploy with --no-verify-jwt.
import { createClient } from 'npm:@supabase/supabase-js@2';

type Item = { Name: string; Value?: string | number };
const ack = () => new Response(JSON.stringify({ ResultCode: 0, ResultDesc: 'Accepted' }), {
  headers: { 'Content-Type': 'application/json' },
});

Deno.serve(async (req) => {
  // With MPESA_CALLBACK_TOKEN set, the URL must carry it. Either way we only act on STK pushes we started,
  // looked up by their unguessable CheckoutRequestID, and only for the amount we asked for.
  const expected = Deno.env.get('MPESA_CALLBACK_TOKEN');
  if (expected && new URL(req.url).searchParams.get('token') !== expected) return new Response('Forbidden', { status: 403 });

  const payload = await req.json().catch(() => null);
  const cb = payload?.Body?.stkCallback;
  if (!cb?.CheckoutRequestID) return ack();

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: row } = await db.from('mpesa_requests').select('*').eq('checkout_request_id', cb.CheckoutRequestID).single();
  if (!row || row.status !== 'pending') return ack(); // unknown or already handled

  if (Number(cb.ResultCode) !== 0) {
    await db.from('mpesa_requests').update({
      status: 'failed', result_code: cb.ResultCode, result_desc: cb.ResultDesc, completed_at: new Date().toISOString(),
    }).eq('id', row.id);
    return ack();
  }

  const items: Item[] = cb.CallbackMetadata?.Item ?? [];
  const get = (name: string) => items.find((i) => i.Name === name)?.Value;
  const receipt = String(get('MpesaReceiptNumber') ?? '');
  const amountMinor = Math.round(Number(get('Amount') ?? 0) * 100);

  if (amountMinor !== Number(row.amount_minor)) {
    await db.from('mpesa_requests').update({
      status: 'success', result_code: 0, receipt, completed_at: new Date().toISOString(),
      result_desc: `Received ${amountMinor / 100} but expected ${Number(row.amount_minor) / 100}: not applied, check by hand`,
    }).eq('id', row.id);
    return ack();
  }

  const { error } = row.fee_id
    ? await db.rpc('record_fee_payment', { p_fee: row.fee_id, p_amount_minor: amountMinor, p_reference: receipt, p_method: 'mpesa' })
    : await db.rpc('record_stock_payment', {
        p_request: row.stock_request_id,
        p_amount_minor: amountMinor,
        p_reference: receipt,
        p_method: 'mpesa',
      });

  await db.from('mpesa_requests').update({
    status: 'success',
    result_code: 0,
    receipt,
    // If the money arrived but could not be applied (e.g. paid twice), leave a note for an admin.
    result_desc: error ? `Received but not applied: ${error.message}` : cb.ResultDesc,
    completed_at: new Date().toISOString(),
  }).eq('id', row.id);
  if (error) console.error('Payment not applied', receipt, error.message);
  return ack();
});
