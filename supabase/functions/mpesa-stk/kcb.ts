// KCB BUNI M-Pesa Express, the same rail Little Scientist uses on Paybill 522533.
// Secrets: KCB_CLIENT_ID, KCB_CLIENT_SECRET (from developer.buni.kcbgroup.com, set by the owner).
// Settings: KCB_ENVIRONMENT (production|sandbox), KCB_ACCOUNT_NUMBER (8170860), KCB_INVOICE_BRAND (PESARA).
// The STK prompt reads "KCB Bank" with invoice "8170860-PESARA"; money lands in Pesara's KCB account.
const prod = () => (Deno.env.get('KCB_ENVIRONMENT') ?? 'production').toLowerCase() === 'production';
const host = () => (prod() ? 'https://api.buni.kcbgroup.com' : 'https://uat.buni.kcbgroup.com');

let cache: { token: string; until: number } | null = null;

export function kcbConfigured() {
  return Boolean(Deno.env.get('KCB_CLIENT_ID') && Deno.env.get('KCB_CLIENT_SECRET'));
}

async function kcbToken(): Promise<string> {
  if (cache && cache.until > Date.now() + 60_000) return cache.token;
  const id = Deno.env.get('KCB_CLIENT_ID'); const secret = Deno.env.get('KCB_CLIENT_SECRET');
  if (!id || !secret) throw new Error('KCB payments are not switched on yet');
  const res = await fetch(`${host()}/token?grant_type=client_credentials`, {
    method: 'POST',
    headers: { Authorization: `Basic ${btoa(`${id}:${secret}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: '', signal: AbortSignal.timeout(10_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(`KCB sign-in failed (${res.status})`);
  cache = { token: data.access_token, until: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
  return cache.token;
}

const messageId = (ref: string) =>
  (Date.now().toString(36) + ref.replace(/[^A-Za-z0-9]/g, '').slice(0, 8) + crypto.randomUUID().replace(/-/g, '').slice(0, 8)).slice(0, 32);

export async function kcbStkPush(opts: { phone: string; amountShillings: number; reference: string; callbackUrl: string }) {
  const account = (Deno.env.get('KCB_ACCOUNT_NUMBER') ?? '8170860').replace(/[^A-Za-z0-9]/g, '').slice(0, 12);
  const brand = (Deno.env.get('KCB_INVOICE_BRAND') ?? 'PESARA').replace(/[^A-Za-z0-9]/g, '').slice(0, Math.max(1, 23 - account.length));
  const res = await fetch(`${host()}/mm/api/request/1.0.0/stkpush`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await kcbToken()}`, 'Content-Type': 'application/json',
      routeCode: '207', operation: 'STKPush', messageId: messageId(opts.reference),
    },
    body: JSON.stringify({
      phoneNumber: opts.phone,
      amount: String(Math.ceil(opts.amountShillings)),
      invoiceNumber: `${account}-${brand}`.slice(0, 24),
      sharedShortCode: true,
      orgShortCode: '',
      orgPassKey: '',
      callbackUrl: opts.callbackUrl,
      transactionDescription: `Pesara ${opts.reference}`.slice(0, 13),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.json().catch(() => ({}));
  if (body.fault) throw new Error(body.fault.description ?? body.fault.message ?? 'KCB refused the request');
  const r = body.response ?? {};
  if (!res.ok || !(r.ResponseCode === 0 || r.ResponseCode === '0') || !r.CheckoutRequestID) {
    throw new Error(r.ResponseDescription ?? body.header?.statusDescription ?? `KCB STK push failed (${res.status})`);
  }
  return { checkoutRequestId: String(r.CheckoutRequestID), merchantRequestId: String(r.MerchantRequestID ?? '') };
}
