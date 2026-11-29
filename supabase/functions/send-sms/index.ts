// Supabase "Send SMS" auth hook: delivers login codes through Taifa Mobile.
// Deploy: supabase functions deploy send-sms --no-verify-jwt
// Secrets: SEND_SMS_HOOK_SECRET (from Auth > Hooks), TAIFA_SMS_URL, TAIFA_API_KEY, TAIFA_SENDER_ID
import { Webhook } from 'https://esm.sh/standardwebhooks@1.0.0';

type HookPayload = { user: { phone: string }; sms: { otp: string } };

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

  const to = payload.user.phone.replace(/^\+/, '');
  const message = `${payload.sms.otp} is your Pesara code. It expires in 5 minutes. Do not share it with anyone.`;

  // TODO: match this request to the Taifa Mobile API used in the Jameiyah app
  // (endpoint, auth header and field names) before going live.
  const res = await fetch(Deno.env.get('TAIFA_SMS_URL')!, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${Deno.env.get('TAIFA_API_KEY')}`,
    },
    body: JSON.stringify({ to, message, sender_id: Deno.env.get('TAIFA_SENDER_ID') }),
  });

  if (!res.ok) {
    console.error('Taifa SMS failed', res.status, await res.text());
    return hookError(502, 'Could not send the SMS code');
  }
  return new Response(JSON.stringify({}), { headers: { 'Content-Type': 'application/json' } });
});
