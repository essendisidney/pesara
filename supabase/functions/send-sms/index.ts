// Supabase "Send SMS" auth hook: delivers login codes through Taifa Mobile.
// Same Taifa request as our other apps (CREDA, OptiRide, Sanga): POST JSON with the key in the `api-key` header.
// Deploy: supabase functions deploy send-sms --no-verify-jwt
// Secrets: SEND_SMS_HOOK_SECRET (from Auth > Hooks), TAIFA_API_KEY, TAIFA_SENDER_ID (default SIDNET)
import { Webhook } from 'npm:standardwebhooks@1.0.0';

type HookPayload = { user: { phone: string }; sms: { otp: string } };
type TaifaRow = { status_code?: string; status_desc?: string; message_id?: string };

const TAIFA_URL = 'https://api.taifamobile.co.ke/sms/sendsms';
const hookSecret = (Deno.env.get('SEND_SMS_HOOK_SECRET') ?? '').replace('v1,whsec_', '');

function hookError(status: number, message: string) {
  return new Response(JSON.stringify({ error: { http_code: status, message } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  const body = await req.text();
  let payload: HookPayload;
  try {
    payload = new Webhook(hookSecret).verify(body, Object.fromEntries(req.headers)) as HookPayload;
  } catch {
    return hookError(401, 'Invalid hook signature');
  }

  const apiKey = (Deno.env.get('TAIFA_API_KEY') ?? '').trim();
  if (!apiKey) return hookError(500, 'SMS is not configured');
  const mobile = '+' + payload.user.phone.replace(/\D/g, '').replace(/^0/, '254');
  // The last line lets Android Chrome fill the code in for the member (WebOTP); it must stay last.
  const message = `${payload.sms.otp} is your Pesara code. It expires in 5 minutes. Do not share it.\n\n@app.pesara.ke #${payload.sms.otp}`;

  let row: TaifaRow | undefined;
  try {
    const res = await fetch(TAIFA_URL, {
      method: 'POST',
      headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mobile,
        response_type: 'json',
        sender_name: (Deno.env.get('TAIFA_SENDER_ID') ?? 'SIDNET').trim(),
        service_id: 0,
        message,
      }),
    });
    const text = await res.text();
    const parsed = JSON.parse(text);
    row = Array.isArray(parsed) ? parsed[0] : parsed;
  } catch (e) {
    console.error('Taifa SMS request failed', String(e));
    return hookError(502, 'Could not send the SMS code');
  }

  // 1000 = sent. 1006 = invalid API key. 1009 = wrong data type.
  if (row?.status_code !== '1000') {
    console.error('Taifa SMS rejected', row?.status_code, row?.status_desc, 'last4', mobile.slice(-4));
    return hookError(502, 'Could not send the SMS code');
  }
  console.log('Taifa SMS sent', row.message_id, 'last4', mobile.slice(-4));
  return new Response(JSON.stringify({}), { headers: { 'Content-Type': 'application/json' } });
});
