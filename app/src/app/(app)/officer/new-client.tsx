// New client and order, in the same order as the WhatsApp message officers send today:
// name, phone, business, amount, location. Shows what the client pays before anything is saved.
import { H, Hero, Money } from '@/components/premium';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Row, ScrollScreen, Segmented, goBack } from '@/components/ui';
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
const AMOUNTS = ['5000', '10000', '15000'];
const KINDS = ['Duka', 'Mboga', 'Kiosk'];
// The officer's last area, so the location is usually already right.
const lastTown = () => { try { return window.localStorage.getItem('pesara.lastTown') ?? ''; } catch { return ''; } };

export default function NewClient() {
  const t = useT();
  const pay = usePayTo();
  // Opened from a website lead: start with what the client already gave us.
  const lead = useLocalSearchParams<{ name?: string; phone?: string; business?: string; amount?: string; town?: string }>();
  const [name, setName] = useState(lead.name ?? '');
  const [phone, setPhone] = useState(lead.phone ?? '');
  const [business, setBusiness] = useState(lead.business ?? '');
  const [amount, setAmount] = useState(lead.amount ?? '');
  const [town, setTown] = useState(lead.town ?? lastTown());
  const [mpesa, setMpesa] = useState('');
  const [sales, setSales] = useState('');
  const [extra, setExtra] = useState(false);
  // Optional chama: the new client is added to the officer's group so the group's payments show together.
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [groupId, setGroupId] = useState<string | null>(null);
  useEffect(() => { supabase.from('member_groups').select('id, name').order('name').then(({ data }) => setGroups((data as { id: string; name: string }[]) ?? [])); }, []);
  const [plan, setPlan] = useState<ExpressPlan>('duka_30');
  const [note, setNote] = useState('');
  const [referrer, setReferrer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ ref: string; name: string; phone?: string; registration_unpaid: boolean; queued?: boolean; refNote?: string } | null>(null);

  const cost = shillingsToMinor(amount || '0') ?? 0;
  const q = cost >= 100000 ? expressQuote(cost, plan) : null;
  const fee = q ? processingFee(q.financed) : 0;

  async function save() {
    setError(null);
    const p = normalizeKenyanPhone(phone);
    if (!p) return setError(t('Enter the client’s phone number, e.g. 0712 345 678.'));
    if (!q) return setError(t('Enter the amount of stock, from KSh 1,000.'));
    const daily = shillingsToMinor(sales);
    if (!daily || daily < 10000) return setError(t('Enter what they sell on a normal day, in shillings.'));
    const code = mpesa.trim().toUpperCase();
    if (code && !/^[A-Z0-9]{10}$/.test(code)) return setError(t('The M-Pesa code has 10 letters and numbers, e.g. UL4JA54H0Q.'));
    try { window.localStorage.setItem('pesara.lastTown', town.trim()); } catch { /* fine */ }
    setBusy(true);
    const res = await callOrQueue('officer_new_client', {
      p_name: name, p_phone: p, p_business: business, p_town: town, p_amount_minor: cost, p_plan: plan, p_daily_sales_minor: daily,
      p_note: [code && `Paid: M-Pesa ${code}`, note.trim()].filter(Boolean).join('. '),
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
    if (groupId) {
      const { error: ge } = await supabase.rpc('add_group_member', { p_group: groupId, p_name: name.trim(), p_phone: p, p_role: 'member' });
      if (ge) refNote = [refNote, t('Not added to the group: {why}', { why: friendlyError(ge) ?? '' })].filter(Boolean).join(' ');
    }
    setDone({ ref: r.ref, name: name.trim(), phone: p, registration_unpaid: r.registration_unpaid, refNote });
  }

  if (done) {
    return (
      <ScrollScreen title={t('New client')}>
        <View style={{ backgroundColor: H.gold, borderRadius: 32, padding: 24, gap: 14, alignItems: 'center' }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: H.bg, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={done.queued ? 'cloud-upload-outline' : 'checkmark'} size={38} color={H.gold} />
          </View>
          <Text style={{ fontWeight: '800', color: H.bg, fontSize: 22, textAlign: 'center' }}>{done.queued ? t('Saved on this phone') : t('Sent to finance')}</Text>
          <Text style={{ color: H.bg, fontSize: 15, opacity: 0.8, textAlign: 'center' }}>{`${done.name} · ${done.ref}`}</Text>
          {q && (
            <View style={{ alignItems: 'center', gap: 2, paddingTop: 4 }}>
              <Text style={{ color: H.bg, fontSize: 14, opacity: 0.8 }}>{t('Client pays now')}</Text>
              <Money minor={q.deposit + fee + (done.registration_unpaid ? REGISTRATION : 0)} size={44} color={H.bg} ksh={H.bg} />
            </View>
          )}
          <Text style={{ color: H.bg, fontSize: 15, textAlign: 'center', lineHeight: 21 }}>
            {`${t('Paybill {p}, Account {a}.', { p: pay.paybill, a: pay.account })} ${done.queued ? t('No signal. Saved on this phone; it sends itself later.') : t('The client gets the price and a signing link by SMS.')}`}
          </Text>
          {done.refNote && <ErrorText>{done.refNote}</ErrorText>}
        </View>
        {!done.queued && done.phone && (
          <Button label={t('Record what they paid')} variant="accent" icon="cash-outline"
            onPress={() => router.push({ pathname: '/officer/collect', params: { phone: done.phone! } })} />
        )}
        <Button label={t('Enter another client')} variant="ghost" icon="person-add-outline" onPress={() => { setDone(null); setGroupId(null); setName(''); setPhone(''); setBusiness(''); setAmount(''); setNote(''); setMpesa(''); }} />
        <Button label={t('Back to field officer')} variant="ghost" onPress={() => goBack()} />
      </ScrollScreen>
    );
  }

  return (
    <ScrollScreen title={t('New client')}>
      <Card>
        <Field label={t('Name')} value={name} onChangeText={setName} autoCapitalize="words" placeholder="Lilian Wangui" />
        <Field label={t('Phone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0714 553 926"
          hint={normalizeKenyanPhone(phone) ? formatKenyanPhone(normalizeKenyanPhone(phone) as string) : undefined} />
        <Segmented<string> label={t('Stock amount')} value={AMOUNTS.includes(amount) ? amount : amount ? 'other' : null}
          onChange={(v) => setAmount(v === 'other' ? '' : v)}
          options={[...AMOUNTS.map((a) => ({ value: a, label: `${Number(a) / 1000}k` })), { value: 'other', label: t('Other') }]} />
        {!AMOUNTS.includes(amount) && <Field label={t('Amount (KSh)')} value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="7,000" />}
        <Segmented<string> label={t('What they sell')} value={KINDS.includes(business) ? business : business ? 'other' : null}
          onChange={(v) => setBusiness(v === 'other' ? '' : v)}
          options={[...KINDS.map((k) => ({ value: k, label: t(k) })), { value: 'other', label: t('Other') }]} />
        {!KINDS.includes(business) && <Field label={t('Business (what they sell)')} value={business} onChangeText={setBusiness} placeholder={t('Chemist, kuku, samaki, welding…')} />}
        <Segmented<ExpressPlan> label={t('Pay back in')} value={plan} onChange={setPlan}
          options={OPEN_PLANS.map((k) => ({ value: k, label: t(EXPRESS_PLANS[k].label) }))} />
        <Field label={t('Sales a day (KSh)')} value={sales} onChangeText={setSales} keyboardType="numeric" placeholder="3,000" hint={t('What they sell on a normal day. A rough figure is fine.')} />
        <Field label={t('Location')} value={town} onChangeText={setTown} placeholder="Bilal" />
        <Field label={t('Already paid? M-Pesa code (optional)')} value={mpesa} onChangeText={setMpesa} autoCapitalize="characters" placeholder="UL4JA54H0Q" />
        {groups.length > 0 && (
          <Segmented<string> label={t('Chama or group (optional)')} value={groupId ?? 'none'} onChange={(v) => setGroupId(v === 'none' ? null : v)}
            options={[{ value: 'none', label: t('None') }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} />
        )}
        {extra ? (
          <>
            <Field label={t('Referred by another member? Their phone (optional)')} value={referrer} onChangeText={setReferrer} keyboardType="phone-pad" placeholder="0712 345 678" />
            <Field label={t('Note for finance (optional)')} value={note} onChangeText={setNote} />
          </>
        ) : (
          <Button label={t('Add a note or referrer')} variant="ghost" onPress={() => setExtra(true)} />
        )}
      </Card>

      {q && (
        <Hero>
          <View style={{ gap: 2 }}>
            <Text style={{ color: H.soft, fontSize: 14 }}>{t('Pays today, new client')}</Text>
            <Money minor={q.deposit + fee + REGISTRATION} size={48} />
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {Array.from({ length: Math.min(q.weeks, 12) }).map((_, k) => <View key={k} style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.18)' }} />)}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: H.soft, fontSize: 14 }}>{t('Then weekly')}</Text>
            <Text style={{ color: H.cream, fontSize: 17, fontWeight: '800' }}>{`${q.weeks} × ${formatKsh(q.weekly[q.weekly.length - 1])}`}</Text>
          </View>
        </Hero>
      )}
      {q && <Body muted>{t('Deposit {d} + fee {f} + registration {r}. No interest, no late charges.', { d: formatKsh(q.deposit), f: formatKsh(fee), r: formatKsh(REGISTRATION) })}</Body>}
      {error && <ErrorText>{error}</ErrorText>}
      <Button label={t('Send to finance')} variant="accent" icon="send-outline" loading={busy} onPress={save} />
    </ScrollScreen>
  );
}
