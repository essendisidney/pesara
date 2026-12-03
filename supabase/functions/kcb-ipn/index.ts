// KCB Buni IPN: KCB calls this after money lands in Pesara's KCB account (paybill 522533, account 8170860).
// Deploy with --no-verify-jwt. Every notification is stored once (by transactionReference).
// It only counts as a bank receipt when KCB's signature checks out against KCB_IPN_PUBLIC_KEY
// (SHA256withRSA over the raw body, base64 in the Signature header). Until that key is set, notifications
// are kept for finance to see but never confirm a payment on their own.
import { createClient } from 'npm:@supabase/supabase-js@2';

const reply = (id: string, code: number, msg: string) =>
  new Response(JSON.stringify({ transactionID: id, statusCode: code, statusMessage: msg }), {
    headers: { 'Content-Type': 'application/json' },
  });

async function verify(raw: string, sig: string | null): Promise<boolean> {
  const pem = Deno.env.get('KCB_IPN_PUBLIC_KEY');
  if (!pem || !sig) return false;
  try {
    const b64 = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
    const key = await crypto.subtle.importKey('spki', Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const s = Uint8Array.from(atob(sig.trim()), (c) => c.charCodeAt(0));
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, s, new TextEncoder().encode(raw));
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const raw = await req.text();
  if (raw.length > 20000) return new Response('Too large', { status: 413 });
  let p: Record<string, unknown>;
  try { p = JSON.parse(raw); } catch { return reply('', 1, 'Invalid JSON'); }
  const ref = String(p.transactionReference ?? '').trim();
  if (!ref) return reply('', 1, 'transactionReference missing');

  const verified = await verify(raw, req.headers.get('Signature') ?? req.headers.get('signature'));
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { error } = await db.rpc('kcb_ipn_receive', { p_payload: p, p_verified: verified });
  if (error) {
    console.error('kcb-ipn', ref, error.message);
    return reply(ref, 1, 'Not saved, please retry');
  }
  return reply(ref, 0, 'Notification received');
});
