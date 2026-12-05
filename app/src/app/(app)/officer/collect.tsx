import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { scrollToTop } from '@/components/refresh';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Loading, Pill, ScrollScreen, Segmented } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { callOrQueue } from '@/lib/outbox';
import { OutboxBanner } from '@/components/outbox-banner';
import { Chip, H } from '@/components/premium';
import { BigMoney } from '@/components/fx';
import { MAINTENANCE_MINOR, PASSBOOK_MINOR, REGISTRATION_MINOR } from '@/lib/joining-fees';
import { formatDate, formatKsh, shillingsToMinor } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';
import { useT } from '@/lib/i18n';
import { usePayTo } from '@/lib/pay-to';

const REGISTRATION = REGISTRATION_MINOR;
const PASSBOOK = PASSBOOK_MINOR;

type OpenOrder = { request_id: string; ref: string; owed_minor: number; checking_minor: number; late_minor: number; next_due_date: string | null; next_due_minor: number | null };
type Person = { member_id: string | null; full_name: string | null; phone: string; starter_pack: string; has_passbook: boolean; savings_minor: number; maintenance_due_months: number; open_order: OpenOrder | null };
type Pick = { registration: boolean; passbook: boolean; months: string; savings: string; repay: string; sadaqah: string };
type Payment = { ref: string; amount: string; paid_to: 'kcb' | 'gab' };
const EMPTY_PAYMENT: Payment = { ref: '', amount: '', paid_to: 'kcb' };
type Group = { id: string; name: string; treasurer_name: string | null; group_members: { member_id: string | null; phone: string | null }[] };
type Remittance = { id: string; mpesa_ref: string; amount_minor: number; status: string; submitted_at: string; review_note: string | null };

function Tick({ on, label, onPress, disabled }: { on: boolean; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={disabled ? undefined : onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, opacity: disabled ? 0.45 : 1 }}>
      <View style={{ width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.green, backgroundColor: on ? colors.green : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        {on && <Text style={{ color: '#fff', fontWeight: '900' }}>✓</Text>}
      </View>
      <Text style={{ color: colors.ink, fontSize: 15 }}>{label}</Text>
    </Pressable>
  );
}

const keyOf = (p: { member_id: string | null; phone: string }) => p.member_id ?? p.phone;

// A field officer sends one M-Pesa payment for several members and says who paid what.
export default function Collect() {
  const t = useT();
  const pay = usePayTo();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [history, setHistory] = useState<Remittance[]>([]);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [payments, setPayments] = useState<Payment[]>([{ ...EMPTY_PAYMENT }]);
  const setPayment = (i: number, patch: Partial<Payment>) => setPayments((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [groups, setGroups] = useState<Group[]>([]);
  const { group: startGroup, phone: startPhone } = useLocalSearchParams<{ group?: string; phone?: string }>();
  const [group, setGroup] = useState<string | null>(startGroup ?? null);
  // Each client shows only the order payment; registration, passbook, monthly fee, savings and sadaqah open on tap.
  const [openExtra, setOpenExtra] = useState<Set<string>>(new Set());
  const [find, setFind] = useState(startPhone ? String(startPhone).replace(/^\+?254/, '0') : '');

  const load = useCallback(async () => {
    const [{ data: p }, { data: h }] = await Promise.all([
      supabase.rpc('my_registrations'),
      supabase.from('remittances').select('id, mpesa_ref, amount_minor, status, submitted_at, review_note').order('submitted_at', { ascending: false }).limit(10),
    ]);
    setPeople((p as Person[]) ?? []);
    setHistory((h as Remittance[]) ?? []);
    const { data: g } = await supabase.from('member_groups').select('id, name, treasurer_name, group_members(member_id, phone)').order('name');
    setGroups((g as Group[]) ?? []);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const pick = (id: string) => picks[id] ?? { registration: false, passbook: false, months: '', savings: '', repay: '', sadaqah: '' };
  const setPick = (id: string, patch: Partial<Pick>) => setPicks((all) => ({ ...all, [id]: { ...pick(id), ...patch } }));
  const lineTotal = (id: string) => {
    const x = pick(id);
    const months = /^\d{1,2}$/.test(x.months.trim()) ? Number(x.months) : 0;
    const saved = shillingsToMinor(x.savings || '0') ?? 0;
    const repaid = shillingsToMinor(x.repay || '0') ?? 0;
    const gift = shillingsToMinor(x.sadaqah || '0') ?? 0;
    return (x.registration ? REGISTRATION : 0) + (x.passbook ? PASSBOOK : 0) + months * MAINTENANCE_MINOR + (saved > 0 ? saved : 0) + (repaid > 0 ? repaid : 0) + (gift > 0 ? gift : 0);
  };
  const total = (people ?? []).reduce((s, p) => s + lineTotal(keyOf(p)), 0);
  const inGroup = (p: Person) => {
    if (!group) return true;
    const g = groups.find((x) => x.id === group);
    return !!g?.group_members.some((m) => (m.member_id && m.member_id === p.member_id) || (m.phone && m.phone === p.phone));
  };
  const visible = (people ?? []).filter(inGroup);
  // Chama day: put each member's weekly payment (or what is late) in their repayment box in one tap.
  const fillDues = () => setPicks((all) => {
    const next = { ...all };
    for (const p of visible) {
      const o = p.open_order;
      if (!o || o.owed_minor <= 0) continue;
      const due = Math.min(o.late_minor > 0 ? o.late_minor : (o.next_due_minor ?? 0), o.owed_minor);
      if (due > 0) next[keyOf(p)] = { ...pick(keyOf(p)), repay: String(Math.round(due / 100)) };
    }
    return next;
  });
  const sentMinor = payments.reduce((sum, x) => sum + (shillingsToMinor(x.amount || '0') ?? 0), 0);

  async function submit() {
    setError(null);
    setDone(null);
    const lines = (people ?? []).filter((p) => lineTotal(keyOf(p)) > 0).map((p) => {
      const x = pick(keyOf(p));
      const who = p.member_id ? { member_id: p.member_id } : { phone: p.phone };
      const months = /^\d{1,2}$/.test(x.months.trim()) ? Number(x.months) : 0;
      const saved = shillingsToMinor(x.savings || '0') ?? 0;
      const repaid = shillingsToMinor(x.repay || '0') ?? 0;
      const repay = repaid > 0 && p.open_order ? { request_id: p.open_order.request_id, repayment_minor: repaid } : {};
      const gift = shillingsToMinor(x.sadaqah || '0') ?? 0;
      return { ...who, registration: x.registration, passbook: x.passbook, maintenance_months: months, savings_minor: saved > 0 ? saved : 0, sadaqah_minor: gift > 0 ? gift : 0, ...repay };
    });
    if (lines.length === 0) return setError(t('Enter what each member paid.'));
    const pays = payments.map((x) => ({ mpesa_ref: x.ref.replace(/\s/g, '').toUpperCase(), amount_minor: shillingsToMinor(x.amount || '0') ?? 0, paid_to: x.paid_to }));
    if (pays.some((x) => !/^[A-Z0-9]{10}$/.test(x.mpesa_ref))) return setError(t('Each M-Pesa code has 10 letters and numbers, e.g. UKU754JAHB.'));
    if (pays.some((x) => x.amount_minor <= 0)) return setError(t('Enter the amount of each M-Pesa payment.'));
    if (sentMinor !== total) return setError(t('The members add up to {a} but the payments add up to {b}. Check who paid what.', { a: formatKsh(total), b: formatKsh(sentMinor) }));
    setBusy(true);
    const res = await callOrQueue('submit_collection', { p_payments: pays, p_lines: lines }, `${pays.map((x) => x.mpesa_ref).join(', ')} · ${formatKsh(sentMinor)}`);
    setBusy(false);
    if (!res.queued && res.error) return setError(friendlyError(res.error));
    setDone(res.queued
      ? t('No signal: {amount} saved on this phone. It sends itself later.', { amount: formatKsh(sentMinor), n: lines.length })
      : t('Sent for checking: {amount} for {n} member(s).', { amount: formatKsh(sentMinor), n: lines.length }));
    setPicks({}); setPayments([{ ...EMPTY_PAYMENT }]);
    scrollToTop();
    load();
  }

  if (!people) return <ScrollScreen title={t('Send collections')}><Loading /></ScrollScreen>;

  return (
    <ScrollScreen title={t('Send collections')} onRefresh={load}
      top={
        <View style={{ gap: 8 }}>
          <Text style={{ color: H.soft, fontSize: 14 }}>{t('Total collected')}</Text>
          <BigMoney minor={total} size={46} />
          <Text style={{ color: H.gold, fontSize: 14 }}>{t('Pay it to Paybill {p}, Account {a}', { p: pay.paybill, a: pay.account })}</Text>
        </View>
      }>
      <OutboxBanner />
      {done && (
        <View style={{ backgroundColor: H.gold, borderRadius: 22, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: H.bg, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: H.gold, fontWeight: '900', fontSize: 18 }}>✓</Text>
          </View>
          <Text style={{ color: H.bg, fontWeight: '700', flex: 1, fontSize: 15 }}>{done}</Text>
        </View>
      )}
      <Body muted>{t('Enter what each client paid. Then pay the total and add the M-Pesa code at the bottom.')}</Body>
      {people.length === 0 && <Body muted>{t('Only members you registered show here.')}</Body>}
      {(people.length > 5 || !!find) && <Field label="" value={find} onChangeText={setFind} placeholder={t('Find a client by name or phone')} />}
      {groups.length > 0 && (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Chip label={t('Everyone')} on={!group} onPress={() => setGroup(null)} />
            {groups.map((g) => <Chip key={g.id} label={g.name} on={group === g.id} onPress={() => setGroup(g.id)} />)}
          </View>
          {group && (
            <Button label={t('Fill each member\'s weekly payment')} variant="ghost" icon="flash-outline" onPress={fillDues} />
          )}
          {group && <Body muted>{t('The treasurer can pay for the whole group in one M-Pesa.')}</Body>}
        </View>
      )}
      {visible.filter((p) => !find.trim() || `${p.full_name ?? ''} ${p.phone}`.toLowerCase().includes(find.trim().toLowerCase()) || p.phone.endsWith(find.replace(/\D/g, '').replace(/^0/, ''))).map((p) => {
        const k = keyOf(p);
        const x = pick(k);
        const regDone = ['paid', 'waived', 'checking'].includes(p.starter_pack);
        // Open by default when something other than the order is due or already filled in.
        const extraOpen = openExtra.has(k) || !p.open_order || !!(x.registration || x.passbook || x.months || x.savings || x.sadaqah);
        return (
          <Card key={k}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: lineTotal(k) > 0 ? H.gold : colors.greenSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.display, color: colors.green, fontSize: 15 }}>{(p.full_name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?'}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 15 }} numberOfLines={1}>{p.full_name ?? formatKenyanPhone(p.phone)}</Text>
                {p.open_order && <Text style={{ fontSize: 13, color: p.open_order.late_minor > 0 ? colors.danger : colors.muted }} numberOfLines={1}>
                  {p.open_order.late_minor > 0 ? t('{amount} is late', { amount: formatKsh(p.open_order.late_minor) }) : p.open_order.next_due_date && p.open_order.next_due_minor != null ? t('Next: {amount} due {date}', { amount: formatKsh(p.open_order.next_due_minor), date: formatDate(p.open_order.next_due_date) }) : p.open_order.ref}
                </Text>}
              </View>
              {lineTotal(k) > 0 && <Text style={{ fontFamily: fonts.figure, fontSize: 16, color: colors.green }}>{formatKsh(lineTotal(k))}</Text>}
            </View>
            {p.open_order && (
              <View style={{ gap: 8, padding: 12, borderRadius: 16, backgroundColor: colors.fill }}>
                <Text style={{ color: colors.muted, fontSize: 13 }}>{t('Order {ref}: {amount} left to pay', { ref: p.open_order.ref, amount: formatKsh(p.open_order.owed_minor) })}</Text>
                {p.open_order.checking_minor > 0 && <Text style={{ color: colors.muted }}>{t('{amount} handed in, waiting to be checked', { amount: formatKsh(p.open_order.checking_minor) })}</Text>}
                {p.open_order.owed_minor > 0 && (
                  <Field label={t('Repayment collected (KSh)')} value={x.repay} onChangeText={(v) => setPick(k, { repay: v })} keyboardType="number-pad"
                    placeholder={String(Math.round(Math.min(p.open_order.late_minor > 0 ? p.open_order.late_minor : (p.open_order.next_due_minor ?? 0), p.open_order.owed_minor) / 100))} />
                )}
              </View>
            )}
            {!extraOpen && (
              <Pressable onPress={() => setOpenExtra((o) => new Set(o).add(k))} accessibilityRole="button" hitSlop={6}>
                <Text style={{ color: colors.green, fontWeight: '700' }}>
                  {`${t('Other payments')}${!regDone || p.maintenance_due_months > 0 ? ` · ${[!regDone ? t('registration due') : null, p.maintenance_due_months > 0 ? (p.maintenance_due_months === 1 ? t('monthly fee due') : t('{n} months fee due', { n: p.maintenance_due_months })) : null].filter(Boolean).join(', ')}` : ''}`}
                </Text>
              </Pressable>
            )}
            {extraOpen && <>
            <Tick on={x.registration} label={p.starter_pack === 'checking' ? t('Registration (being checked)') : regDone ? t('Registration (already paid)') : t('Registration KSh 600')} disabled={regDone}
              onPress={() => setPick(k, { registration: !x.registration })} />
            <Tick on={x.passbook} label={p.has_passbook ? t('Passbook (already has one)') : t('Passbook KSh 100')} disabled={p.has_passbook}
              onPress={() => setPick(k, { passbook: !x.passbook })} />
            <Field label={`${t('Maintenance: months paid (KSh 200 each)')}${p.maintenance_due_months > 0 ? ` · ${t('{n} due', { n: p.maintenance_due_months })}` : ''}`} value={x.months}
              onChangeText={(v) => setPick(k, { months: v })} keyboardType="number-pad" placeholder={p.maintenance_due_months > 0 ? String(p.maintenance_due_months) : t('e.g. 1')} />
            <Field label={t('Sadaqah round-up (KSh, optional)')} value={x.sadaqah} onChangeText={(v) => setPick(k, { sadaqah: v })} keyboardType="number-pad"
              placeholder={(() => { const r = lineTotal(k) - (shillingsToMinor(x.sadaqah || '0') ?? 0); const up = Math.ceil(r / 50000) * 50000 - r; return r > 0 && up > 0 ? t('{n} rounds up to {total}', { n: Math.round(up / 100), total: formatKsh(r + up) }) : t('e.g. 50'); })()} />
            <Field label={`${t('Savings (KSh)')}${p.savings_minor > 0 ? ` · ${t('{amount} saved so far', { amount: formatKsh(p.savings_minor) })}` : ''}`} value={x.savings}
              onChangeText={(v) => setPick(k, { savings: v })} keyboardType="number-pad" placeholder={t('e.g. 500')} />
            </>}
          </Card>
        );
      })}
      {people.length > 0 && (
        <Card style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Text style={{ fontFamily: fonts.displayMedium, fontSize: 18, color: colors.ink }}>{t('Pay it in')}</Text>
            <Text style={{ fontFamily: fonts.figure, fontSize: 20, color: colors.ink }}>{formatKsh(total)}</Text>
          </View>
          <Body muted>{t('Pay it to Paybill {p}, Account {a}, then enter the M-Pesa code below.', { p: pay.paybill, a: pay.account })}</Body>
          {payments.map((x, i) => (
            <View key={i} style={{ gap: 10, paddingTop: i ? 12 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
              <Field label={payments.length > 1 ? t('Payment {n}: M-Pesa code', { n: i + 1 }) : t('M-Pesa code')} value={x.ref} onChangeText={(v) => setPayment(i, { ref: v })}
                autoCapitalize="characters" placeholder={t('e.g. UKU754JAHB')} maxLength={12} />
              <Field label={t('Amount (KSh)')} value={x.amount} onChangeText={(v) => setPayment(i, { amount: v })} keyboardType="number-pad" />
              {/* Every collection now goes to the KCB Paybill; the old GAB account is closed to new money. */}
              {payments.length > 1 && (
                <Button label={t('Remove this payment')} variant="ghost" onPress={() => setPayments((all) => all.filter((_, j) => j !== i))} />
              )}
            </View>
          ))}
          <Button label={t('Add another M-Pesa payment')} variant="ghost" icon="add" onPress={() => setPayments((all) => [...all, { ...EMPTY_PAYMENT }])} />
          {sentMinor > 0 && sentMinor !== total && (
            <ErrorText>{t('Does not match: you collected {a} but the payments add up to {b}, a difference of {d}.', { a: formatKsh(total), b: formatKsh(sentMinor), d: formatKsh(Math.abs(total - sentMinor)) })}</ErrorText>
          )}
          {error && <ErrorText>{error}</ErrorText>}
          <Button label={t('Send for checking')} variant="accent" onPress={submit} loading={busy} disabled={total === 0} />
        </Card>
      )}
      {history.length > 0 && (
        <>
          <Heading>{t('Recent collections')}</Heading>
          <Card>
            {history.map((h) => (
              <View key={h.id} style={{ gap: 4, paddingVertical: 4 }}>
                <Text style={{ color: colors.ink }}>{`${formatDate(h.submitted_at)} · ${h.mpesa_ref} · ${formatKsh(h.amount_minor)}`}</Text>
                <Pill label={h.status === 'pending' ? t('Waiting for Pesara to check') : h.status === 'confirmed' ? t('Confirmed') : t('Rejected: {why}', { why: h.review_note ?? '' })}
                  tone={h.status === 'pending' ? 'warn' : h.status === 'confirmed' ? 'good' : 'bad'} />
              </View>
            ))}
          </Card>
        </>
      )}
    </ScrollScreen>
  );
}
