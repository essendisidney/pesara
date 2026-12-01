// Starts an M-Pesa STK push for a stock instalment, or for a member fee (Starter Pack or upfront payment).
// KCB BUNI (Paybill 522533, account 8170860) when KCB_CLIENT_ID/SECRET are set; otherwise Safaricom Daraja
// (MPESA_ENV, MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_SHORTCODE, MPESA_PASSKEY). MPESA_CALLBACK_TOKEN is optional.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { stkPush } from './daraja.ts';
import { kcbConfigured, kcbStkPush } from './kcb.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const url = Deno.env.get('SUPABASE_URL')!;
  const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json(401, { error: 'Sign in again' });

  const body = await req.json().catch(() => ({}));
  const { stock_request_id, fee_id } = body;
  let { amount_minor } = body;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  let target: { stock_request_id: string | null; fee_id: string | null; reference: string };

  if (typeof fee_id === 'string') {
    // A fee is always paid in full, so the amount comes from the fee itself.
    const { data: fee } = await admin.from('member_fees').select('id, member_id, kind, amount_minor, status').eq('id', fee_id).single();
    if (!fee || fee.member_id !== user.id) return json(404, { error: 'Payment not found' });
    if (fee.status !== 'due') return json(409, { error: 'This has already been paid' });
    amount_minor = fee.amount_minor;
    target = { stock_request_id: null, fee_id: fee.id, reference: fee.kind === 'registration' ? 'STARTER' : 'UPFRONT' };
  } else {
    if (typeof stock_request_id !== 'string' || !Number.isInteger(amount_minor) || amount_minor < 100 || amount_minor % 100 !== 0) {
      return json(400, { error: 'Invalid payment request' });
    }
    const { data: order } = await admin.from('stock_requests')
      .select('id, ref, member_id, status, sale_price_minor, paid_minor').eq('id', stock_request_id).single();
    if (!order || order.member_id !== user.id) return json(404, { error: 'Order not found' });
    if (!['supplier_paid', 'delivered'].includes(order.status)) return json(409, { error: 'This order is not taking payments' });
    if (amount_minor > order.sale_price_minor - order.paid_minor) return json(409, { error: 'That is more than you owe' });
    target = { stock_request_id: order.id, fee_id: null, reference: order.ref };
  }

  const { data: profile } = await admin.from('profiles').select('phone').eq('id', user.id).single();

  try {
    const token = Deno.env.get('MPESA_CALLBACK_TOKEN');
    const args = {
      phone: profile!.phone,
      amountShillings: amount_minor / 100,
      reference: target.reference,
      callbackUrl: `${url}/functions/v1/mpesa-callback${token ? `?token=${encodeURIComponent(token)}` : ''}`,
    };
    const push = kcbConfigured() ? await kcbStkPush(args) : await stkPush(args);
    const { data: row, error } = await admin.from('mpesa_requests').insert({
      member_id: user.id,
      stock_request_id: target.stock_request_id,
      fee_id: target.fee_id,
      phone: profile!.phone,
      amount_minor,
      checkout_request_id: push.checkoutRequestId,
      merchant_request_id: push.merchantRequestId,
    }).select('id').single();
    if (error) throw error;
    return json(200, { id: row.id });
  } catch (e) {
    console.error('STK push failed', e);
    return json(502, { error: 'Could not reach M-Pesa. Please try again.' });
  }
});
