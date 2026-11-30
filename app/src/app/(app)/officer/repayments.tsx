import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Text, View } from 'react-native';

import { Body, Button, Card, Empty, Heading, Loading, Pill, Row, ScrollScreen } from '@/components/ui';
import { formatDate, formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Line = {
  request_id: string; ref: string; member_id: string; member_name: string | null; member_phone: string; officer_name: string | null;
  next_due_date: string | null; next_due_minor: number | null; overdue_minor: number; days_late: number; owed_minor: number; express: boolean;
};

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Who is late, who is due today and this week. Officers see their own members; staff see everyone.
// Members get SMS reminders automatically: the day before, on the day, and when late. Never a charge.
export default function Repayments() {
  const [rows, setRows] = useState<Line[] | null>(null);
  const load = useCallback(() => supabase.rpc('repayment_watchlist').then(({ data }) => setRows((data as Line[]) ?? [])), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!rows) return <ScrollScreen title="Repayments"><Loading /></ScrollScreen>;
  const today = todayIso();
  const week = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const late = rows.filter((r) => r.overdue_minor > 0);
  const dueToday = rows.filter((r) => r.overdue_minor === 0 && r.next_due_date === today);
  const thisWeek = rows.filter((r) => r.overdue_minor === 0 && r.next_due_date && r.next_due_date > today && r.next_due_date <= week);
  const sum = (l: Line[], f: (x: Line) => number) => l.reduce((s, x) => s + f(x), 0);

  const item = (r: Line, tone: 'bad' | 'warn' | 'neutral') => (
    <Card key={r.request_id}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ fontWeight: '800', color: colors.ink }}>{r.member_name ?? formatKenyanPhone(r.member_phone)}</Text>
        <Text style={{ color: colors.muted }}>{r.ref}</Text>
      </View>
      {tone === 'bad'
        ? <Pill label={`${formatKsh(r.overdue_minor)} late · ${r.days_late} day${r.days_late === 1 ? '' : 's'}`} tone="bad" />
        : <Pill label={`${formatKsh(r.next_due_minor)} due ${r.next_due_date === today ? 'today' : formatDate(r.next_due_date)}`} tone={tone} />}
      <Row label="Still owed on this order" value={formatKsh(r.owed_minor)} />
      {r.officer_name && <Row label="Officer" value={r.officer_name} />}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}><Button label="Call" variant="ghost" icon="call-outline" onPress={() => Linking.openURL(`tel:+${r.member_phone}`)} /></View>
        <View style={{ flex: 1 }}><Button label="Record payment" variant="ghost" icon="cash-outline"
          onPress={() => router.push({ pathname: '/officer/express', params: { phone: r.member_phone } })} /></View>
      </View>
    </Card>
  );

  return (
    <ScrollScreen title="Repayments" onRefresh={load}>
      <Body muted>Members get an SMS the day before, on the day and when late. Nothing extra is ever charged. Call late members to agree a plan.</Body>
      {rows.length === 0 && <Empty icon="checkmark-done-outline" title="No open orders" body="When members have Duka Stock to pay, they show here." />}
      {late.length > 0 && <Heading>{`Late: ${late.length} · ${formatKsh(sum(late, (x) => x.overdue_minor))}`}</Heading>}
      {late.map((r) => item(r, 'bad'))}
      {dueToday.length > 0 && <Heading>{`Due today: ${dueToday.length} · ${formatKsh(sum(dueToday, (x) => x.next_due_minor ?? 0))}`}</Heading>}
      {dueToday.map((r) => item(r, 'warn'))}
      {thisWeek.length > 0 && <Heading>{`Due this week: ${thisWeek.length} · ${formatKsh(sum(thisWeek, (x) => x.next_due_minor ?? 0))}`}</Heading>}
      {thisWeek.map((r) => item(r, 'neutral'))}
      {rows.length > 0 && late.length + dueToday.length + thisWeek.length === 0 && <Body muted>Nothing late or due this week.</Body>}
    </ScrollScreen>
  );
}
