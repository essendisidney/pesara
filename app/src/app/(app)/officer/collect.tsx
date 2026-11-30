import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Loading, Pill, ScrollScreen } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { PASSBOOK_MINOR, REGISTRATION_MINOR } from '@/lib/joining-fees';
import { formatDate, formatKsh, shillingsToMinor } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

const REGISTRATION = REGISTRATION_MINOR;
const PASSBOOK = PASSBOOK_MINOR;

type Person = { member_id: string; full_name: string | null; phone: string; starter_pack: string; has_passbook: boolean; savings_minor: number };
type Pick = { registration: boolean; passbook: boolean; savings: string };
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

// A field officer sends one M-Pesa payment for several members and says who paid what.
export default function Collect() {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [history, setHistory] = useState<Remittance[]>([]);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [ref, setRef] = useState('');
  const [sent, setSent] = useState('');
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

  const pick = (id: string) => picks[id] ?? { registration: false, passbook: false, savings: '' };
  const setPick = (id: string, patch: Partial<Pick>) => setPicks((all) => ({ ...all, [id]: { ...pick(id), ...patch } }));
  const lineTotal = (id: string) => {
    const x = pick(id);
    return (x.registration ? REGISTRATION : 0) + (x.passbook ? PASSBOOK : 0) + (shillingsToMinor(x.savings || '0') ?? 0);
  };
  const total = (people ?? []).reduce((s, p) => s + lineTotal(p.member_id), 0);
  const sentMinor = shillingsToMinor(sent || '0') ?? 0;

  async function submit() {
    setError(null);
    setDone(null);
    const lines = (people ?? []).filter((p) => lineTotal(p.member_id) > 0).map((p) => {
      const x = pick(p.member_id);
      return { member_id: p.member_id, registration: x.registration, passbook: x.passbook, savings_minor: shillingsToMinor(x.savings || '0') ?? 0 };
    });
    if (lines.length === 0) return setError('Tick what each member paid.');
    if (!/^[A-Z0-9]{10}$/.test(ref.replace(/\s/g, '').toUpperCase())) return setError('The M-Pesa code has 10 letters and numbers, e.g. UKU754JAHB.');
    if (sentMinor !== total) return setError(`The members add up to ${formatKsh(total)} but you sent ${formatKsh(sentMinor)}. Check who paid what.`);
    setBusy(true);
    const { error: e } = await supabase.rpc('submit_remittance', { p_ref: ref, p_amount_minor: sentMinor, p_lines: lines });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setDone(`Sent for checking: ${formatKsh(sentMinor)} for ${lines.length} member${lines.length > 1 ? 's' : ''}.`);
    setPicks({}); setRef(''); setSent('');
    load();
  }

  if (!people) return <ScrollScreen title="Send collections"><Loading /></ScrollScreen>;

  return (
    <ScrollScreen title="Send collections">
      <Body muted>Send the money you collected to Pesara's KCB account (Paybill 522522) in one M-Pesa payment. Then tick what each member paid and enter the M-Pesa code.</Body>
      {people.length === 0 && <Body muted>Register members first. Only people you registered appear here.</Body>}
      {people.map((p) => {
        const x = pick(p.member_id);
        const regDone = p.starter_pack === 'paid' || p.starter_pack === 'waived';
        return (
          <Card key={p.member_id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '800', color: colors.ink }}>{p.full_name ?? formatKenyanPhone(p.phone)}</Text>
              {lineTotal(p.member_id) > 0 && <Text style={{ fontWeight: '800', color: colors.green }}>{formatKsh(lineTotal(p.member_id))}</Text>}
            </View>
            <Tick on={x.registration} label={regDone ? 'Registration (already paid)' : 'Registration KSh 600'} disabled={regDone}
              onPress={() => setPick(p.member_id, { registration: !x.registration })} />
            <Tick on={x.passbook} label={p.has_passbook ? 'Passbook (already has one)' : 'Passbook KSh 100'} disabled={p.has_passbook}
              onPress={() => setPick(p.member_id, { passbook: !x.passbook })} />
            <Field label={`Savings (KSh)${p.savings_minor > 0 ? ` · saved so far ${formatKsh(p.savings_minor)}` : ''}`} value={x.savings}
              onChangeText={(v) => setPick(p.member_id, { savings: v })} keyboardType="number-pad" placeholder="e.g. 400" />
          </Card>
        );
      })}
      {people.length > 0 && (
        <Card style={{ backgroundColor: colors.greenSoft }}>
          <Heading>{`Total collected: ${formatKsh(total)}`}</Heading>
          <Field label="Amount you sent by M-Pesa (KSh)" value={sent} onChangeText={setSent} keyboardType="number-pad" />
          {sentMinor > 0 && sentMinor !== total && (
            <ErrorText>{`Does not match: you collected ${formatKsh(total)} but sent ${formatKsh(sentMinor)}, a difference of ${formatKsh(Math.abs(total - sentMinor))}.`}</ErrorText>
          )}
          <Field label="M-Pesa code" value={ref} onChangeText={setRef} autoCapitalize="characters" placeholder="e.g. UKU754JAHB" maxLength={12} />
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
