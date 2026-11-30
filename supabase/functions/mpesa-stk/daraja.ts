// Safaricom Daraja helpers. MPESA_ENV=production switches from the sandbox to live.
const base = () =>
  Deno.env.get('MPESA_ENV') === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';

export async function darajaToken(): Promise<string> {
  const key = Deno.env.get('MPESA_CONSUMER_KEY');
  const secret = Deno.env.get('MPESA_CONSUMER_SECRET');
  if (!key || !secret) throw new Error('M-Pesa is not configured');
  const res = await fetch(`${base()}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${btoa(`${key}:${secret}`)}` },
  });
  if (!res.ok) throw new Error(`Daraja auth failed (${res.status})`);
  return (await res.json()).access_token;
}

// Daraja wants the timestamp in Kenyan time: YYYYMMDDHHmmss
export function darajaTimestamp(now = new Date()): string {
  const eat = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  return eat.toISOString().replace(/[-:T]/g, '').slice(0, 14);
}

export async function stkPush(opts: { phone: string; amountShillings: number; reference: string; callbackUrl: string }) {
  const shortcode = Deno.env.get('MPESA_SHORTCODE')!;
  const passkey = Deno.env.get('MPESA_PASSKEY')!;
  const timestamp = darajaTimestamp();
  const res = await fetch(`${base()}/mpesa/stkpush/v1/processrequest`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await darajaToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      BusinessShortCode: shortcode,
      Password: btoa(`${shortcode}${passkey}${timestamp}`),
      Timestamp: timestamp,
      TransactionType: 'CustomerPayBillOnline',
      Amount: opts.amountShillings,
      PartyA: opts.phone,
      PartyB: shortcode,
      PhoneNumber: opts.phone,
      CallBackURL: opts.callbackUrl,
      AccountReference: opts.reference.slice(0, 12),
      TransactionDesc: 'Pesara payment',
    }),
  });
  const body = await res.json();
  if (!res.ok || body.ResponseCode !== '0') {
    throw new Error(body.errorMessage ?? body.ResponseDescription ?? `STK push failed (${res.status})`);
  }
  return { checkoutRequestId: body.CheckoutRequestID as string, merchantRequestId: body.MerchantRequestID as string };
}
