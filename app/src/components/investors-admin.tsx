// Admin → Investors: the pool as investors see it, each investor's account, adding an investor,
// recording money in and out, and sharing out each finished month's profit.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { InvestorDashboard } from '@/components/investor-dashboard';
import { Body, Button, Card, ErrorText, Field, Heading, Loading, Pill, Row, Segmented } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { friendlyError } from '@/lib/errors';
import { InvestorView, loadInvestorView, monthName } from '@/lib/investor';
import { formatKsh } from '@/lib/money';
import { formatKenyanPhone, normalizeKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Kind = 'capital_in' | 'capital_out' | 'profit_paid';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });
const minor = (ksh: string) => Math.round(Number(ksh.replace(/[^\d.]/g, '')) * 100);

export function InvestorsAdmin() {
  const [pool, setPool] = useState<InvestorView | null>(null);
  const [one, setOne] = useState<InvestorView | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // add investor
  const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [share, setShare] = useState('30'); const [ref, setRef] = useState('');
  // money
  const [kind, setKind] = useState<Kind>('capital_in'); const [amt, setAmt] = useState(''); const [mref, setMref] = useState(''); const [date, setDate] = useState(today());

  const fail = (e: { message?: string }) => setErr(friendlyError(e) ?? 'Something went wrong.');
  const load = useCallback(async () => {
    try {
      setPool(await loadInvestorView());
      setOne(pick ? await loadInvestorView(pick) : null);
    } catch (e) { fail(e as { message?: string }); }
  }, [pick]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function addInvestor() {
    setErr(null); setMsg(null);
    const p = normalizeKenyanPhone(phone);
    if (!p) return setErr('Enter a Kenyan mobile number.');
    const { data, error } = await supabase.rpc('save_investor', { p_id: null, p_name: name, p_phone: p, p_share_pct: Number(share), p_agreement_ref: ref });
    if (error) return fail(error);
    setName(''); setPhone(''); setRef('');
    setMsg(`${name.trim()} is added. They can sign in with ${formatKenyanPhone(p)} and will see the investor view only.`);
    setPick(data as string);
  }

  async function recordMoney() {
    setErr(null); setMsg(null);
    if (!pick) return;
    const m = minor(amt);
    if (!m || m % 100 !== 0) return setErr('Enter the amount in whole shillings.');
    const { error } = await supabase.rpc('record_investor_money', { p_investor: pick, p_kind: kind, p_amount_minor: m, p_reference: mref, p_date: date });
    if (error) return fail(error);
    setAmt(''); setMref('');
    setMsg(`${formatKsh(m)} recorded.`);
    load();
  }

  function shareOut(month: string) {
    confirmAction(`Share out ${monthName(month)}?`, 'Each investor gets their share of that month\'s stock profit, and any write-offs come off their capital. This is posted to the books and cannot be done twice.', 'Share out', async () => {
      setErr(null); setMsg(null);
      const { data, error } = await supabase.rpc('allocate_investor_profit', { p_month: `${month}-01` });
      if (error) return fail(error);
      const r = data as { profit_minor: number; investors: { name: string; profit_minor: number }[] };
      setMsg(`${monthName(month)} shared out: ${r.investors.map((i) => `${i.name} ${formatKsh(i.profit_minor)}`).join(', ') || 'no investor had capital that month'}.`);
      load();
    });
  }

  if (!pool) return err ? <ErrorText>{err}</ErrorText> : <Loading />;
  const list = pool.investors ?? [];

  return (
    <>
      <Heading>Investors</Heading>
      {list.length === 0 && <Body muted>No investors yet. Add one below once their Mudaraba agreement is signed.</Body>}
      {list.map((i) => (
        <Card key={i.id} onPress={() => setPick(pick === i.id ? null : i.id)}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontWeight: '800', color: colors.ink, flex: 1 }}>{i.name}</Text>
            {!i.signed_in ? <Pill label="Not signed in" tone="warn" /> : i.status !== 'active' ? <Pill label="Closed" /> : <Pill label={pick === i.id ? 'Open' : 'View'} tone="good" />}
          </View>
          <Row label="Capital" value={formatKsh(i.capital_minor)} />
          <Row label="Share of profit" value={`${Number(i.profit_share_pct)}% to the investor`} />
          <Body muted>{formatKenyanPhone(i.phone)}</Body>
        </Card>
      ))}

      {msg && <Body>{msg}</Body>}
      {err && <ErrorText>{err}</ErrorText>}

      {pick && (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.ink }}>Record money for {list.find((i) => i.id === pick)?.name}</Text>
          <Segmented label="What happened" value={kind} onChange={setKind}
            options={[{ value: 'capital_in', label: 'Capital in' }, { value: 'capital_out', label: 'Capital returned' }, { value: 'profit_paid', label: 'Profit paid' }]} />
          <Field label="Amount (KSh)" value={amt} onChangeText={setAmt} keyboardType="numeric" placeholder="500,000" />
          <Field label="Bank or M-Pesa reference" value={mref} onChangeText={setMref} autoCapitalize="characters" />
          <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
          <Button label="Record" icon="checkmark" onPress={recordMoney} />
          <Body muted>Capital in posts to KCB and Investor capital. Profit paid can only be what has been shared out and not yet paid.</Body>
        </Card>
      )}

      {(pool.months_to_share ?? []).length > 0 && (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.ink }}>Months to share out</Text>
          <Body muted>Do this after the month&apos;s books are closed. Profit is what Pesara earned from repayments that month.</Body>
          {(pool.months_to_share ?? []).map((m) => <Button key={m} label={`Share out ${monthName(m)}`} variant="ghost" icon="pie-chart-outline" onPress={() => shareOut(m)} />)}
        </Card>
      )}

      <Card>
        <Text style={{ fontWeight: '700', color: colors.ink }}>Add an investor</Text>
        <Field label="Full name or company" value={name} onChangeText={setName} />
        <Field label="Phone they will sign in with" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0712 345 678" />
        <Field label="Investor's share of profit (%)" value={share} onChangeText={setShare} keyboardType="numeric" hint="Pesara keeps the rest as the manager (mudarib). The standard is 30. Minimum first investment: KSh 50,000 staff, KSh 100,000 others; top-ups in KSh 50,000 steps; 6-month term." />
        <Field label="Agreement reference" value={ref} onChangeText={setRef} placeholder="MUD-001" />
        <Button label="Add investor" variant="ghost" icon="person-add-outline" onPress={addInvestor} />
      </Card>

      {one?.account ? <InvestorDashboard v={one} /> : <InvestorDashboard v={pool} />}
    </>
  );
}
