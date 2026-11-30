import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Loading, Pill, ScrollScreen, Segmented } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { MAINTENANCE_MINOR, PASSBOOK_MINOR, REGISTRATION_MINOR } from '@/lib/joining-fees';
import { formatDate, formatKsh, shillingsToMinor } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

const REGISTRATION = REGISTRATION_MINOR;
const PASSBOOK = PASSBOOK_MINOR;

type Person = { member_id: string | null; full_name: string | null; phone: string; starter_pack: string; has_passbook: boolean; savings_minor: number; maintenance_due_months: number };
type Pick = { registration: boolean; passbook: boolean; savings: string; months: string };
type Payment = { ref: string; amount: string; paid_to: 'kcb' | 'gab' };
const EMPTY_PAYMENT: Payment = { ref: '', amount: '', paid_to: 'kcb' };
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
  const [people, setPeople] = useState<Person[] | null>(null);
  const [history, setHistory] = useState<Remittance[]>([]);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [payments, setPayments] = useState<Payment[]>([{ ...EMPTY_PAYMENT }]);
  const setPayment = (i: number, patch: Partial<Payment>) => setPayments((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [{ data: p }, { data: h }] = await Promise.all([
      supabase.rpc('my_registrations'),
      supabase.from('remittances').select('id, mpesa_ref, amount_minor, status, submitted_at, review_note').order('submitted_at', { ascending: false }).limit(10),
    ]);
    setPeople((p as Person[]) ?? []);
    setHistory((h as Remittance[]) ?? []);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const pick = (id: string) => picks[id] ?? { registration: false, passbook: false, savings: '', months: '' };
  const setPick = (id: string, patch: Partial<Pick>) => setPicks((all) => ({ ...all, [id]: { ...pick(id), ...patch } }));
  const lineTotal = (id: string) => {
    const x = pick(id);
    const months = /^\d{1,2}$/.test(x.months.trim()) ? Number(x.months) : 0;
    return (x.registration ? REGISTRATION : 0) + (x.passbook ? PASSBOOK : 0) + months * MAINTENANCE_MINOR + (shillingsToMinor(x.savings || '0') ?? 0);
  };
  const total = (people ?? []).reduce((s, p) => s + lineTotal(keyOf(p)), 0);
  const sentMinor = payments.reduce((sum, x) => sum + (shillingsToMinor(x.amount || '0') ?? 0), 0);

  async function submit() {
    setError(null);
    setDone(null);
    const lines = (people ?? []).filter((p) => lineTotal(keyOf(p)) > 0).map((p) => {
      const x = pick(keyOf(p));
      const who = p.member_id ? { member_id: p.member_id } : { phone: p.phone };
      const months = /^\d{1,2}$/.test(x.months.trim()) ? Number(x.months) : 0;
      return { ...who, registration: x.registration, passbook: x.passbook, maintenance_months: months, savings_minor: shillingsToMinor(x.savings || '0') ?? 0 };
    });
    if (lines.length === 0) return setError('Tick what each member paid.');
    const pays = payments.map((x) => ({ mpesa_ref: x.ref.replace(/\s/g, '').toUpperCase(), amount_minor: shillingsToMinor(x.amount || '0') ?? 0, paid_to: x.paid_to }));
    if (pays.some((x) => !/^[A-Z0-9]{10}$/.test(x.mpesa_ref))) return setError('Each M-Pesa code has 10 letters and numbers, e.g. UKU754JAHB.');
    if (pays.some((x) => x.amount_minor <= 0)) return setError('Enter the amount of each M-Pesa payment.');
    if (sentMinor !== total) return setError(`The members add up to ${formatKsh(total)} but the payments add up to ${formatKsh(sentMinor)}. Check who paid what.`);
    setBusy(true);
    const { error: e } = await supabase.rpc('submit_collection', { p_payments: pays, p_lines: lines });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setDone(`Sent for checking: ${formatKsh(sentMinor)} for ${lines.length} member${lines.length > 1 ? 's' : ''}.`);
    setPicks({}); setPayments([{ ...EMPTY_PAYMENT }]);
    load();
  }

  if (!people) return <ScrollScreen title="Send collections"><Loading /></ScrollScreen>;

  return (
    <ScrollScreen title="Send collections">
      <Body muted>Send the money you collected to Pesara's KCB account (Paybill 522522, Account 1358798931), ideally in one M-Pesa payment. Then tick what each member paid and enter the M-Pesa code. If the money went in several payments, add each one.</Body>
      {people.length === 0 && <Body muted>Register members first with Register a member. Only people you registered appear here.</Body>}
      {people.map((p) => {
        const k = keyOf(p);
        const x = pick(k);
        const regDone = ['paid', 'waived', 'checking'].includes(p.starter_pack);
        return (
          <Card key={k}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '800', color: colors.ink }}>{p.full_name ?? formatKenyanPhone(p.phone)}</Text>
              {lineTotal(k) > 0 && <Text style={{ fontWeight: '800', color: colors.green }}>{formatKsh(lineTotal(k))}</Text>}
            </View>
            <Tick on={x.registration} label={p.starter_pack === 'checking' ? 'Registration (being checked)' : regDone ? 'Registration (already paid)' : 'Registration KSh 600'} disabled={regDone}
              onPress={() => setPick(k, { registration: !x.registration })} />
            <Tick on={x.passbook} label={p.has_passbook ? 'Passbook (already has one)' : 'Passbook KSh 100'} disabled={p.has_passbook}
              onPress={() => setPick(k, { passbook: !x.passbook })} />
            <Field label={`Maintenance: months paid (KSh 200 each)${p.maintenance_due_months > 0 ? ` · ${p.maintenance_due_months} due` : ''}`} value={x.months}
              onChangeText={(v) => setPick(k, { months: v })} keyboardType="number-pad" placeholder={p.maintenance_due_months > 0 ? String(p.maintenance_due_months) : 'e.g. 1'} />
            <Field label={`Savings (KSh)${p.savings_minor > 0 ? ` · saved so far ${formatKsh(p.savings_minor)}` : ''}`} value={x.savings}
              onChangeText={(v) => setPick(k, { savings: v })} keyboardType="number-pad" placeholder="e.g. 400" />
          </Card>
        );
      })}
      {people.length > 0 && (
        <Card style={{ backgroundColor: colors.greenSoft }}>
          <Heading>{`Total collected: ${formatKsh(total)}`}</Heading>
          {payments.map((x, i) => (
            <View key={i} style={{ gap: 10, paddingTop: i ? 12 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
              <Field label={payments.length > 1 ? `Payment ${i + 1}: M-Pesa code` : 'M-Pesa code'} value={x.ref} onChangeText={(v) => setPayment(i, { ref: v })}
                autoCapitalize="characters" placeholder="e.g. UKU754JAHB" maxLength={12} />
              <Field label="Amount (KSh)" value={x.amount} onChangeText={(v) => setPayment(i, { amount: v })} keyboardType="number-pad" />
              <Segmented<'kcb' | 'gab'> label="Paid to" value={x.paid_to} onChange={(v) => setPayment(i, { paid_to: v })}
                options={[{ value: 'kcb', label: 'Pesara KCB' }, { value: 'gab', label: 'Old GAB account' }]} />
              {payments.length > 1 && (
                <Button label="Remove this payment" variant="ghost" onPress={() => setPayments((all) => all.filter((_, j) => j !== i))} />
              )}
            </View>
          ))}
          <Button label="Add another M-Pesa payment" variant="ghost" icon="add" onPress={() => setPayments((all) => [...all, { ...EMPTY_PAYMENT }])} />
          {sentMinor > 0 && sentMinor !== total && (
            <ErrorText>{`Does not match: you collected ${formatKsh(total)} but the payments add up to ${formatKsh(sentMinor)}, a difference of ${formatKsh(Math.abs(total - sentMinor))}.`}</ErrorText>
          )}
          {error && <ErrorText>{error}</ErrorText>}
          {done && <Text style={{ color: colors.good, fontWeight: '700' }}>{done}</Text>}
          <Button label="Send for checking" variant="accent" onPress={submit} loading={busy} disabled={total === 0} />
        </Card>
      )}
      {history.length > 0 && (
        <>
          <Heading>Recent collections</Heading>
          <Card>
            {history.map((h) => (
              <View key={h.id} style={{ gap: 4, paddingVertical: 4 }}>
                <Text style={{ color: colors.ink }}>{`${formatDate(h.submitted_at)} · ${h.mpesa_ref} · ${formatKsh(h.amount_minor)}`}</Text>
                <Pill label={h.status === 'pending' ? 'Waiting for Pesara to check' : h.status === 'confirmed' ? 'Confirmed' : `Rejected: ${h.review_note ?? ''}`}
                  tone={h.status === 'pending' ? 'warn' : h.status === 'confirmed' ? 'good' : 'bad'} />
              </View>
            ))}
          </Card>
        </>
      )}
    </ScrollScreen>
  );
}
