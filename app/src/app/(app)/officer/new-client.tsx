// New client and order, in the same order as the WhatsApp message officers send today:
// name, phone, business, amount, location. Shows what the client pays before anything is saved.
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Row, ScrollScreen, Segmented } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { callOrQueue } from '@/lib/outbox';
import { supabase } from '@/lib/supabase';
import { EXPRESS_PLANS, OPEN_PLANS, expressQuote, processingFee, type ExpressPlan } from '@/lib/express';
import { useT } from '@/lib/i18n';
import { usePayTo } from '@/lib/pay-to';
import { formatKsh, shillingsToMinor } from '@/lib/money';
import { formatKenyanPhone, normalizeKenyanPhone } from '@/lib/phone';
import { colors } from '@/theme';

const REGISTRATION = 60000;

export default function NewClient() {
  const t = useT();
  const pay = usePayTo();
  // Opened from a website lead: start with what the client already gave us.
  const lead = useLocalSearchParams<{ name?: string; phone?: string; business?: string; amount?: string; town?: string }>();
  const [name, setName] = useState(lead.name ?? '');
  const [phone, setPhone] = useState(lead.phone ?? '');
  const [business, setBusiness] = useState(lead.business ?? '');
  const [amount, setAmount] = useState(lead.amount ?? '');
  const [town, setTown] = useState(lead.town ?? '');
  const [plan, setPlan] = useState<ExpressPlan>('duka_30');
  const [note, setNote] = useState('');
  const [referrer, setReferrer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ ref: string; name: string; registration_unpaid: boolean; queued?: boolean; refNote?: string } | null>(null);

  const cost = shillingsToMinor(amount || '0') ?? 0;
  const q = cost >= 100000 ? expressQuote(cost, plan) : null;
  const fee = q ? processingFee(q.financed) : 0;

  async function save() {
    setError(null);
    const p = normalizeKenyanPhone(phone);
    if (!p) return setError(t('Enter the client’s phone number, e.g. 0712 345 678.'));
    if (!q) return setError(t('Enter the amount of stock, from KSh 1,000.'));
    setBusy(true);
    const res = await callOrQueue('officer_new_client', {
      p_name: name, p_phone: p, p_business: business, p_town: town, p_amount_minor: cost, p_plan: plan, p_note: note,
    }, `${name.trim()} · ${formatKsh(cost)}`);
    setBusy(false);
    if (res.queued) return setDone({ ref: t('saved on this phone'), name: name.trim(), registration_unpaid: true, queued: true });
    if (res.error) return setError(friendlyError(res.error));
    const r = res.data as { ref: string; registration_unpaid: boolean };
    let refNote: string | undefined;
    if (normalizeKenyanPhone(referrer)) {
      const { data: m } = await supabase.from('profiles').select('id').eq('phone', p).maybeSingle();
      const { error: re } = m ? await supabase.rpc('set_referrer', { p_member: (m as { id: string }).id, p_referrer_phone: normalizeKenyanPhone(referrer) }) : { error: null };
      if (re) refNote = t('Referrer not saved: {why}', { why: friendlyError(re) ?? '' });
    }
    setDone({ ref: r.ref, name: name.trim(), registration_unpaid: r.registration_unpaid, refNote });
  }

  if (done) {
    return (
      <ScrollScreen title={t('New client')}>
        <Card>
          <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 18 }}>{`${done.name}: ${done.ref}`}</Text>
          <Body>{done.queued ? t('No signal, so it is saved on this phone. It goes to finance by itself as soon as you have signal; you will see it on the Field officer page until then.') : t('Sent to finance for approval. When it is approved, the client gets an SMS with the price, the weekly payments and a link to sign the agreement.')}</Body>
          {q && <Row label={t('Client pays now')} value={formatKsh(q.deposit + fee + (done.registration_unpaid ? REGISTRATION : 0))} strong />}
          <Body muted>{t('Paybill {p}, Account {a}.', { p: pay.paybill, a: pay.account })}</Body>
          {done.refNote && <ErrorText>{done.refNote}</ErrorText>}
        </Card>
        <Button label={t('Enter another client')} icon="person-add-outline" onPress={() => { setDone(null); setName(''); setPhone(''); setBusiness(''); setAmount(''); setTown(''); setNote(''); }} />
        <Button label={t('Back to field officer')} variant="ghost" onPress={() => router.back()} />
      </ScrollScreen>
    );
  }

  return (
    <ScrollScreen title={t('New client and order')}>
      <Body muted>{t('Fill this in with the client. Finance approves it in the app, the same as on WhatsApp.')}</Body>
      <Card>
        <Field label={t('Full name')} value={name} onChangeText={setName} autoCapitalize="words" placeholder="Lilian Wangui" />
        <Field label={t('Phone number')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0714 553 926"
          hint={normalizeKenyanPhone(phone) ? formatKenyanPhone(normalizeKenyanPhone(phone) as string) : undefined} />
        <Field label={t('Business (what they sell)')} value={business} onChangeText={setBusiness} placeholder={t('Chemist, kuku, samaki, welding…')} />
        <Field label={t('Stock amount (KSh)')} value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="5,000" />
        <Field label={t('Location')} value={town} onChangeText={setTown} placeholder="Bilal" />
        <Segmented<ExpressPlan> label={t('Plan')} value={plan} onChange={setPlan}
          options={OPEN_PLANS.map((k) => ({ value: k, label: t(EXPRESS_PLANS[k].label) }))} />
        <Field label={t('Referred by another member? Their phone (optional)')} value={referrer} onChangeText={setReferrer} keyboardType="phone-pad" placeholder="0712 345 678" />
        <Field label={t('Note for finance (optional)')} value={note} onChangeText={setNote} />
      </Card>

      {q && (
        <>
          <Heading>{t('What the client pays')}</Heading>
          <Card>
            <Row label={t('Deposit (15%)')} value={formatKsh(q.deposit)} />
            <Row label={t('Processing fee')} value={formatKsh(fee)} />
            <Row label={t('Registration (if not paid before)')} value={formatKsh(REGISTRATION)} />
            <Row label={t('Pay now, new client')} value={formatKsh(q.deposit + fee + REGISTRATION)} strong />
            <View style={{ height: 6 }} />
            <Row label={t('Price of the stock')} value={formatKsh(q.price)} />
            <Row label={t('Weekly payments')} value={`${q.weeks} × ${formatKsh(q.weekly[q.weekly.length - 1])}`} strong />
          </Card>
          <Body muted>{t('No interest and no late charges. Finance confirms the price when approving.')}</Body>
        </>
      )}
      {error && <ErrorText>{error}</ErrorText>}
      <Button label={t('Send to finance')} variant="accent" icon="send-outline" loading={busy} onPress={save} />
    </ScrollScreen>
  );
}
