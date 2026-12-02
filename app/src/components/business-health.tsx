// Admin → Performance, top: is Pesara making money, what it must lend to break even, what cash is
// coming in, where the risk sits, and the decisions the numbers point to.
import { DownloadButton } from '@/components/download-button';
import { downloadBusinessReport } from '@/lib/pdf';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Stat } from '@/components/admin-panels';
import { Body, Button, Card, ErrorText, Field, Heading, Loading, Pill, ProgressBar, Row } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { formatDate, formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';

type N = number;
type Month = {
  month: string; income_minor: N; markup_minor: N; fees_minor: N; facilitation_minor: N; charges_minor: N; sms_minor: N;
  written_off_minor: N; other_costs_minor: N; fixed_minor: N; salaries_minor?: N; result_minor: N; lent_minor: N; orders: N; collected_minor: N;
};
type Signal = { tone: 'good' | 'warn' | 'bad'; title: string; detail: string };
type Health = {
  as_of: string; signals: Signal[]; this_month: Month; last_month: Month; months: Month[];
  projected_month_end_minor: N | null;
  breakeven: { fixed_minor: N; salaries_minor?: N; facilitation_avg_minor: N; charges_avg_minor: N; sms_avg_minor: N; monthly_cost_minor: N;
    earn_per_1000_minor: N | null; lend_needed_minor: N | null; orders_needed: N | null; avg_order_minor: N | null };
  growth: { lent_this_minor: N; lent_last_minor: N; orders_this: N; orders_last: N; new_members_this: N; new_members_last: N };
  risk: { outstanding_minor: N; par7_minor: N; par30_minor: N; top5_minor: N; borrowers?: N; largest_minor: N; largest_name: string | null;
    collect_rate: N; due_so_far_minor: N; paid_so_far_minor: N };
  cash: { cash_minor: N; owed_to_staff_minor: N; receivable_minor: N; markup_to_earn_minor: N;
    forecast: { week_start: string; scheduled_minor: N; expected_minor: N }[] };
  costs: { id: string; name: string; monthly_minor: N; active: boolean }[];
};

const ksh = (m: N | null | undefined) => (m == null ? '—' : formatKsh(Number(m)));
const pct = (a: N, b: N) => (Number(b) > 0 ? `${Math.round((Number(a) / Number(b)) * 100)}%` : '—');
const monthName = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-KE', { month: 'short', year: '2-digit' });
function change(now: N, before: N) {
  const a = Number(now), b = Number(before);
  if (!b) return a ? 'new this month' : 'no change';
  const p = Math.round(((a - b) / b) * 100);
  return `${p >= 0 ? '+' : ''}${p}% vs last month`;
}
const TONE = {
  good: { icon: 'checkmark-circle' as const, fg: colors.good, bg: colors.greenSoft },
  warn: { icon: 'alert-circle' as const, fg: colors.warnText, bg: colors.yellowSoft },
  bad: { icon: 'close-circle' as const, fg: colors.danger, bg: colors.dangerSoft },
};

export function BusinessHealth() {
  const [h, setH] = useState<Health | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    supabase.rpc('business_health').then(({ data, error }) => {
      if (error) setErr(friendlyError(error)); else { setErr(null); setH(data as Health); }
    });
  }, []);
  useFocusEffect(load);

  if (err) return <ErrorText>{err}</ErrorText>;
  if (!h) return <Loading />;
  const t = h.this_month;
  const b = h.breakeven;
  const r = h.risk;
  const costsThis = Number(t.income_minor) - Number(t.result_minor);
  const lendProgress = b.lend_needed_minor ? Math.min(1, Number(h.growth.lent_this_minor) / Number(b.lend_needed_minor)) : 0;
  const maxAbs = Math.max(1, ...h.months.map((m) => Math.abs(Number(m.result_minor))));

  return (
    <>
      <Heading>Business health</Heading>
      <Body muted>What the numbers say to do. Red means act now, amber means watch, green means fine.</Body>
      <DownloadButton label="Download business report (PDF)" run={downloadBusinessReport} />
      {h.signals.map((s, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 12, backgroundColor: TONE[s.tone].bg, borderRadius: 18, padding: 14 }}>
          <Ionicons name={TONE[s.tone].icon} size={22} color={TONE[s.tone].fg} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontWeight: '800', color: colors.ink }}>{s.title}</Text>
            <Text style={{ color: colors.ink, opacity: 0.8, lineHeight: 20 }}>{s.detail}</Text>
          </View>
        </View>
      ))}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Stat dark icon={Number(t.result_minor) >= 0 ? 'trending-up' : 'trending-down'} label={`Profit, ${monthName(t.month)} so far`}
          value={ksh(t.result_minor)} note={`${ksh(t.income_minor)} in · ${ksh(costsThis)} out`} />
        <Stat dark icon="flag" label="Lend each month to break even" value={ksh(b.lend_needed_minor)}
          note={b.orders_needed ? `About ${b.orders_needed} orders at ${ksh(b.avg_order_minor)}` : 'Shows once orders are funded'} />
        <Stat icon="cash" label="Pesara earns per KSh 1,000 lent" value={ksh(b.earn_per_1000_minor)} note="Markup plus processing fee" />
        <Stat icon="receipt" label="Monthly running costs" value={ksh(b.monthly_cost_minor)}
          note={`${ksh(b.salaries_minor ?? 0)} salaries${Number(b.fixed_minor) ? ` + ${ksh(b.fixed_minor)} other fixed` : ''} + facilitation, charges, SMS`} />
      </View>

      {b.lend_needed_minor != null && (
        <Card>
          <Row label={`Lent in ${monthName(t.month)}`} value={`${ksh(h.growth.lent_this_minor)} of ${ksh(b.lend_needed_minor)}`} strong />
          <ProgressBar value={lendProgress} />
          {h.projected_month_end_minor != null && <Row label="Month-end profit if this pace holds" value={ksh(h.projected_month_end_minor)} />}
          <Body muted>Markup is counted as members pay, so profit rises through the plan even with no new orders.</Body>
        </Card>
      )}

      <Card>
        <Text style={{ fontWeight: '700', color: colors.ink }}>Profit month by month</Text>
        {h.months.map((m) => {
          const v = Number(m.result_minor);
          return (
            <View key={m.month} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Body muted>{`${monthName(m.month)} · lent ${ksh(m.lent_minor)}`}</Body>
                <Text style={{ fontWeight: '700', color: v < 0 ? colors.danger : colors.good, fontVariant: ['tabular-nums'] }}>{ksh(v)}</Text>
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.fill, overflow: 'hidden' }}>
                <View style={{ width: `${Math.round((Math.abs(v) / maxAbs) * 100)}%`, height: 6, backgroundColor: v < 0 ? colors.danger : colors.good }} />
              </View>
            </View>
          );
        })}
        <Body muted>Profit = fees and markup earned, less salaries (from payroll), officer facilitation, M-Pesa charges, SMS, write-offs and your other fixed costs.</Body>
      </Card>

      <Heading>Growth</Heading>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Stat icon="trending-up" label="Lent this month" value={ksh(h.growth.lent_this_minor)} note={change(h.growth.lent_this_minor, h.growth.lent_last_minor)} />
        <Stat icon="cube" label="Orders this month" value={String(h.growth.orders_this)} note={change(h.growth.orders_this, h.growth.orders_last)} />
        <Stat icon="person-add" label="New members this month" value={String(h.growth.new_members_this)} note={change(h.growth.new_members_this, h.growth.new_members_last)} />
        <Stat icon="repeat" label="Collected this month" value={ksh(t.collected_minor)} note={`${ksh(h.last_month.collected_minor)} last month`} />
      </View>

      <Heading>Cash</Heading>
      <Card>
        <Row label="Cash in KCB, M-Pesa and hand (books)" value={ksh(h.cash.cash_minor)} strong />
        <Row label="Members owe Pesara" value={ksh(h.cash.receivable_minor)} />
        <Row label="Markup still to earn on those orders" value={ksh(h.cash.markup_to_earn_minor)} />
        <Row label="Pesara owes you (paid from your M-Pesa)" value={ksh(h.cash.owed_to_staff_minor)} strong />
      </Card>
      <Card>
        <Text style={{ fontWeight: '700', color: colors.ink }}>Expected in, next 4 weeks</Text>
        {h.cash.forecast.map((f) => (
          <Row key={f.week_start} label={`Week from ${formatDate(f.week_start)}`}
            value={Number(f.expected_minor) === Number(f.scheduled_minor) ? ksh(f.expected_minor) : `${ksh(f.expected_minor)} of ${ksh(f.scheduled_minor)} due`} />
        ))}
        <Row label="Total" value={ksh(h.cash.forecast.reduce((a, f) => a + Number(f.expected_minor), 0))} strong />
        <Body muted>{Number(r.due_so_far_minor)
          ? `Based on the ${r.collect_rate}% collected so far of what has fallen due.`
          : 'Nothing has fallen due yet, so this assumes 95% is collected.'}</Body>
      </Card>

      <Heading>Risk</Heading>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Stat icon="checkmark-done" label="Collected of what fell due" value={Number(r.due_so_far_minor) ? `${r.collect_rate}%` : '—'}
          note={Number(r.due_so_far_minor) ? `${ksh(r.paid_so_far_minor)} of ${ksh(r.due_so_far_minor)}` : 'No payments due yet'} />
        <Stat icon="alert-circle" label="Owed on orders 30+ days late" value={pct(r.par30_minor, r.outstanding_minor)}
          note={`${ksh(r.par30_minor)} · keep under 5%`} />
      </View>
      <Card>
        <Row label="Owed on orders 7+ days late" value={`${ksh(r.par7_minor)} · ${pct(r.par7_minor, r.outstanding_minor)}`} />
        <Row label="Biggest 5 members owe" value={`${ksh(r.top5_minor)} · ${pct(r.top5_minor, r.outstanding_minor)}`} />
        <Row label="Largest single member" value={`${r.largest_name ?? '—'} · ${ksh(r.largest_minor)}`} />
      </Card>

      <RunningCosts costs={h.costs} onSaved={load} />
      <Body muted>{`Business health as of ${formatDate(h.as_of)}.`}</Body>
    </>
  );
}

function RunningCosts({ costs, onSaved }: { costs: Health['costs']; onSaved: () => void }) {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async (id: string | null, n: string, minor: number, active: boolean) => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc('save_business_cost', { p_id: id, p_name: n, p_monthly_minor: minor, p_active: active });
    setBusy(false);
    if (error) { setErr(friendlyError(error)); return false; }
    onSaved();
    return true;
  };
  const add = async () => {
    const ksh = Number(amount.replace(/[^\d]/g, ''));
    if (name.trim().length < 2 || !ksh) { setErr('Enter a name and a monthly amount.'); return; }
    if (await save(null, name.trim(), ksh * 100, true)) { setName(''); setAmount(''); }
  };

  return (
    <>
      <Heading>Fixed running costs</Heading>
      <Card>
        <Body muted>Salaries are counted from the payroll list. Add the other monthly costs that are not in the books: rent, airtime and data, transport, software.</Body>
        {costs.length === 0 && <Body muted>None entered yet.</Body>}
        {costs.map((c) => (
          <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, opacity: c.active ? 1 : 0.5 }}>
            <Text style={{ flex: 1, color: colors.ink }}>{c.name}</Text>
            <Text style={{ fontFamily: fonts.displayMedium, color: colors.ink, fontVariant: ['tabular-nums'] }}>{formatKsh(Number(c.monthly_minor))}</Text>
            <Pressable accessibilityRole="button" onPress={() => save(c.id, c.name, Number(c.monthly_minor), !c.active)} disabled={busy}>
              <Pill label={c.active ? 'Counting' : 'Paused'} tone={c.active ? 'good' : 'neutral'} />
            </Pressable>
          </View>
        ))}
        <Field label="Cost" placeholder="e.g. Office rent" value={name} onChangeText={setName} />
        <Field label="KSh per month" placeholder="15,000" keyboardType="number-pad" value={amount} onChangeText={setAmount} />
        {err && <ErrorText>{err}</ErrorText>}
        <Button label="Add cost" icon="add" onPress={add} loading={busy} variant="ghost" />
      </Card>
    </>
  );
}
