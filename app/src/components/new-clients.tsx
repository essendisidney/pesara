// New clients, step by step: approve (finance) → deposit and fee in (paste the M-Pesa message) →
// agreement signed (on the officer's phone or by SMS link) → pay out (paste the M-Pesa confirmation). Each card shows the next step.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { Body, Button, Card, ErrorText, Heading, Pill, Row, Segmented } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { friendlyError } from '@/lib/errors';
import { formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { parsePayout, parseReceipts } from '@/lib/sms-receipts';
import { supabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';

type Fee = { id: string; amount_minor: number; status: string } | null;
type Item = {
  id: string; ref: string; status: string; name: string | null; phone: string; member_no: string | null;
  business: string | null; location: string | null; note?: string | null; officer: string | null; amount_minor: number; sale_price_minor: number | null;
  upfront: (Fee & { reference: string | null }) | null; registration: Fee;
  contract: { id: string; status: string; link_sent: boolean } | null; payout_ref: string | null;
};

function step(x: Item) {
  if (x.status === 'requested') return { label: 'Waiting for approval', tone: 'warn' as const };
  if (x.status === 'accepted' && x.upfront?.status === 'due') return { label: 'Deposit and fee to record', tone: 'warn' as const };
  if (x.status === 'accepted' && x.contract && x.contract.status !== 'signed') return { label: 'Waiting for signature', tone: 'warn' as const };
  if (x.status === 'accepted') return { label: 'Ready to pay out', tone: 'good' as const };
  if (x.contract?.status === 'pending') return { label: 'Agreement not signed', tone: 'bad' as const };
  return { label: 'Done', tone: 'good' as const };
}

// stage 'in' keeps the cards that still need approval or the deposit; 'out' keeps the ones to pay out or get signed.
const inStage = (x: Item) => x.status === 'requested' || (x.status === 'accepted' && x.upfront?.status === 'due');
const outStage = (x: Item) => !inStage(x) && (x.status === 'accepted' || x.contract?.status === 'pending');

export function NewClients({ finance, stage, title }: { finance: boolean; stage?: 'in' | 'out'; title?: string }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    supabase.rpc('new_client_queue').then(({ data, error }) => {
      if (error) setErr(friendlyError(error)); else { setErr(null); setItems((data as Item[]) ?? []); }
    });
  }, []);
  useFocusEffect(load);

  if (err) return <ErrorText>{err}</ErrorText>;
  const shown = (items ?? []).filter((x) => (stage === 'in' ? inStage(x) : stage === 'out' ? outStage(x) : true));
  if (shown.length === 0) return null;
  return (
    <>
      <Heading>{`${title ?? 'New clients'} (${shown.length})`}</Heading>
      {shown.map((x) => <ClientCard key={x.id} x={x} finance={finance} onChange={load} />)}
    </>
  );
}

function ClientCard({ x, finance, onChange }: { x: Item; finance: boolean; onChange: () => void }) {
  const [paste, setPaste] = useState('');
  const [from, setFrom] = useState<'staff' | 'kcb'>('staff');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const s = step(x);
  const run = async (fn: () => PromiseLike<{ error: { message?: string } | null }>, ok: string) => {
    setBusy(true); setErr(null); setMsg(null);
    const { error } = await fn();
    setBusy(false);
    if (error) return setErr(friendlyError(error));
    setPaste(''); setMsg(ok); onChange();
  };

  function approve() {
    confirmAction(`Approve ${x.ref}?`, `${x.name}: stock of ${formatKsh(x.amount_minor)}. The client gets an SMS with the price, the weekly payments and a link to sign.`, 'Approve',
      () => run(() => supabase.rpc('approve_client_order', { p_request: x.id }), 'Approved. The client has been sent the price and a signing link.'));
  }

  async function recordUpfront() {
    const r = parseReceipts(paste)[0];
    if (!r || !x.upfront) return setErr('Paste the M-Pesa message that shows the money received, with its code.');
    const up = Number(x.upfront.amount_minor);
    const reg = x.registration?.status === 'due' ? Number(x.registration.amount_minor) : 0;
    if (r.amount_minor === up) {
      return run(() => supabase.rpc('record_fee_payment', { p_fee: x.upfront!.id, p_amount_minor: up, p_reference: `${r.mpesa_ref}-UP`, p_method: 'bank' }), `${formatKsh(up)} recorded (${r.mpesa_ref}).`);
    }
    if (reg && r.amount_minor === up + reg) {
      setBusy(true); setErr(null);
      const a = await supabase.rpc('record_fee_payment', { p_fee: x.upfront.id, p_amount_minor: up, p_reference: `${r.mpesa_ref}-UP`, p_method: 'bank' });
      if (a.error) { setBusy(false); return setErr(friendlyError(a.error)); }
      return run(() => supabase.rpc('record_fee_payment', { p_fee: x.registration!.id, p_amount_minor: reg, p_reference: `${r.mpesa_ref}-REG`, p_method: 'bank' }),
        `${formatKsh(up + reg)} recorded: deposit and fee, and registration (${r.mpesa_ref}).`);
    }
    setErr(`This message is ${formatKsh(r.amount_minor)}. The deposit and fee are ${formatKsh(up)}${reg ? `, or ${formatKsh(up + reg)} with registration` : ''}.`);
  }

  function payout() {
    const p = parsePayout(paste);
    if (!p) return setErr('Paste the M-Pesa confirmation: "… Confirmed. Ksh… sent to …".');
    if (p.amount_minor !== Number(x.amount_minor)) return setErr(`This payout is ${formatKsh(p.amount_minor)} but the order is ${formatKsh(x.amount_minor)}.`);
    const other = p.phone && p.phone !== x.phone;
    confirmAction(`Mark ${x.ref} paid out?`,
      `${formatKsh(p.amount_minor)} to ${p.name ?? 'the client'}${p.phone ? ` (${formatKenyanPhone(p.phone)})` : ''}, charge ${formatKsh(p.fee_minor)}, ${p.mpesa_ref}, from ${from === 'staff' ? 'your own M-Pesa (Pesara owes you)' : 'KCB'}.${other ? ' Note: this number is not the client\'s.' : ''}`,
      'Mark paid', () => run(() => supabase.rpc('mark_supplier_paid_from', { p_request: x.id, p_reference: p.mpesa_ref, p_paid_from: from, p_fee_minor: p.fee_minor }), `Paid out (${p.mpesa_ref}). Weekly payments are running.`));
  }

  function sendLink() {
    if (!x.contract) return;
    confirmAction('Send the signing link?', `${x.name} gets an SMS on ${formatKenyanPhone(x.phone)} with a link to read and sign the agreement.`, 'Send',
      () => run(() => supabase.rpc('send_sign_link', { p_contract: x.contract!.id }), 'Link sent by SMS.'));
  }

  const upfrontDue = x.status === 'accepted' && x.upfront?.status === 'due';
  const unsigned = !!x.contract && x.contract.status !== 'signed';
  const readyToPay = x.status === 'accepted' && x.upfront?.status !== 'due' && !unsigned;
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.greenSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.display, color: colors.green, fontSize: 15 }}>{(x.name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?'}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 15 }} numberOfLines={1}>{x.name ?? formatKenyanPhone(x.phone)}</Text>
          <Text style={{ color: colors.muted, fontSize: 13 }} numberOfLines={2}>{[x.ref, x.member_no, x.business, x.location, x.officer ? `Officer ${x.officer}` : null].filter(Boolean).join(' · ')}</Text>
        </View>
      </View>
      <Pill label={s.label} tone={s.tone} />
      {!!x.note && <Body>{x.note}</Body>}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {([
          [x.sale_price_minor != null && x.status !== 'requested' ? 'Price' : 'Stock', x.sale_price_minor != null && x.status !== 'requested' ? x.sale_price_minor : x.amount_minor, null],
          x.upfront ? ['Deposit and fee', x.upfront.amount_minor, x.upfront.status === 'due' ? 'not paid' : 'paid'] : null,
          x.registration?.status === 'due' ? ['Registration', x.registration.amount_minor, 'owed'] : null,
        ].filter(Boolean) as [string, number, string | null][]).map(([l, v, note]) => (
          <View key={l} style={{ flex: 1, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 8, gap: 2, backgroundColor: note === 'not paid' || note === 'owed' ? colors.yellowSoft : colors.fill }}>
            <Text style={{ fontSize: 12, color: colors.muted }} numberOfLines={1}>{l}</Text>
            <Text style={{ fontFamily: fonts.figure, fontSize: 14, color: colors.ink }}>{formatKsh(Number(v))}</Text>
            {note && <Text style={{ fontSize: 11.5, fontWeight: '700', color: note === 'paid' ? colors.good : colors.warnText }}>{note}</Text>}
          </View>
        ))}
      </View>
      {x.payout_ref && <Row label="Paid out" value={x.payout_ref} />}

      {finance && x.status === 'requested' && <Button label="Approve" icon="checkmark-circle-outline" loading={busy} onPress={approve} />}
      {!finance && x.status === 'requested' && <Body muted>Finance will approve it in the app.</Body>}

      {finance && (upfrontDue || readyToPay) && (
        <>
          <TextInput value={paste} onChangeText={setPaste} multiline placeholder={upfrontDue ? 'Paste the M-Pesa message for the deposit and fee' : 'Paste the M-Pesa confirmation of the payout'}
            placeholderTextColor={colors.muted}
            style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 12, minHeight: 74, color: colors.ink, textAlignVertical: 'top' }} />
          {readyToPay && <Segmented label="Paid from" value={from} onChange={setFrom} options={[{ value: 'staff', label: 'My M-Pesa' }, { value: 'kcb', label: 'KCB' }]} />}
          <Button label={upfrontDue ? 'Record deposit and fee' : 'Mark paid out'} icon={upfrontDue ? 'cash-outline' : 'send-outline'} loading={busy} onPress={upfrontDue ? recordUpfront : payout} />
        </>
      )}

      {x.contract?.status === 'pending' && x.status !== 'requested' && (
        <>
          {x.status === 'accepted' && x.upfront?.status !== 'due' && <Body muted>Pay out only after the client signs.</Body>}
          <Button label="Sign now with the client" icon="create-outline" onPress={() => router.push({ pathname: '/contract/[id]', params: { id: x.contract!.id } })} />
          <Button label={x.contract.link_sent ? 'Send the signing link again' : 'Send the signing link'} variant="ghost" icon="chatbubble-ellipses-outline" loading={busy} onPress={sendLink} />
        </>
      )}
      {msg && <Body>{msg}</Body>}
      {err && <ErrorText>{err}</ErrorText>}
    </Card>
  );
}
