// Starts an M-Pesa STK push for a member's stock instalment.
// Secrets: MPESA_ENV, MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_SHORTCODE, MPESA_PASSKEY, MPESA_CALLBACK_TOKEN
import { createClient } from 'npm:@supabase/supabase-js@2';

import { stkPush } from './daraja.ts';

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

  const { stock_request_id, amount_minor } = await req.json().catch(() => ({}));
  if (typeof stock_request_id !== 'string' || !Number.isInteger(amount_minor) || amount_minor < 100 || amount_minor % 100 !== 0) {
    return json(400, { error: 'Invalid payment request' });
  }

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: order } = await admin.from('stock_requests')
    .select('id, ref, member_id, status, sale_price_minor, paid_minor').eq('id', stock_request_id).single();
  if (!order || order.member_id !== user.id) return json(404, { error: 'Order not found' });
  if (!['supplier_paid', 'delivered'].includes(order.status)) return json(409, { error: 'This order is not taking payments' });
  if (amount_minor > order.sale_price_minor - order.paid_minor) return json(409, { error: 'That is more than you owe' });

  const { data: profile } = await admin.from('profiles').select('phone').eq('id', user.id).single();

  try {
    const token = Deno.env.get('MPESA_CALLBACK_TOKEN')!;
    const push = await stkPush({
      phone: profile!.phone,
      amountShillings: amount_minor / 100,
      reference: order.ref,
      callbackUrl: `${url}/functions/v1/mpesa-callback?token=${encodeURIComponent(token)}`,
    });
    const { data: row, error } = await admin.from('mpesa_requests').insert({
      member_id: user.id,
      stock_request_id: order.id,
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
