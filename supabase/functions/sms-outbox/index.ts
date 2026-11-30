// Sends queued Pesara SMS (receipts, reminders) through Taifa. Called every 10 minutes by pg_cron and by the
// admin app after confirming money. It takes no input: it only sends what the database queued, and rows are
// claimed atomically (claim_sms_batch), so overlapping calls never send a message twice.
// Secrets: TAIFA_API_KEY, TAIFA_SENDER_ID (default SIDNET). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided.
import { createClient } from 'npm:@supabase/supabase-js@2';

const TAIFA_URL = 'https://api.taifamobile.co.ke/sms/sendsms';
type TaifaRow = { status_code?: string; status_desc?: string; message_id?: string };
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const apiKey = (Deno.env.get('TAIFA_API_KEY') ?? '').trim();
  const sender = (Deno.env.get('TAIFA_SENDER_ID') ?? 'SIDNET').trim();
  if (!apiKey) return new Response(JSON.stringify({ error: 'SMS not configured' }), { status: 500, headers: cors });

  const { data: rows, error } = await db.rpc('claim_sms_batch', { p_limit: 50 });
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: cors });

  let sent = 0;
  let failed = 0;
  for (const r of (rows ?? []) as { id: number; phone: string; message: string; attempts: number }[]) {
    let row: TaifaRow | undefined;
    let err: string | null = null;
    try {
      const res = await fetch(TAIFA_URL, {
        method: 'POST',
        headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile: '+' + r.phone, response_type: 'json', sender_name: sender, service_id: 0, message: r.message }),
      });
      const parsed = JSON.parse(await res.text());
      row = Array.isArray(parsed) ? parsed[0] : parsed;
      if (row?.status_code !== '1000') err = `${row?.status_code ?? '?'} ${row?.status_desc ?? ''}`.trim();
    } catch (e) {
      err = String(e).slice(0, 200);
    }
    if (err) {
      failed++;
      await db.from('sms_outbox').update({ attempts: r.attempts + 1, last_error: err, status: r.attempts + 1 >= 5 ? 'failed' : 'pending' }).eq('id', r.id);
    } else {
      sent++;
      await db.from('sms_outbox').update({ attempts: r.attempts + 1, status: 'sent', sent_at: new Date().toISOString(), last_error: null }).eq('id', r.id);
    }
  }
  return new Response(JSON.stringify({ sent, failed }), { headers: { ...cors, 'Content-Type': 'application/json' } });
});
