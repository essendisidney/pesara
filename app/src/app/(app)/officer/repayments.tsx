import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar, Body, Card, Empty, Loading, ScrollScreen, type IconName } from '@/components/ui';
import { formatDate, formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius } from '@/theme';
import { useT } from '@/lib/i18n';
import { usePayTo } from '@/lib/pay-to';

type Line = {
  request_id: string; ref: string; member_id: string; member_name: string | null; member_phone: string; officer_name: string | null;
  next_due_date: string | null; next_due_minor: number | null; overdue_minor: number; days_late: number; owed_minor: number; express: boolean;
};
type Bucket = 'late' | 'today' | 'week' | 'later';
type Filter = 'all' | Bucket;

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const BUCKET: Record<Bucket, { label: string; tone: string; soft: string; icon: IconName }> = {
  late: { label: 'Late', tone: colors.danger, soft: colors.dangerSoft, icon: 'alert-circle' },
  today: { label: 'Due today', tone: colors.warnText, soft: colors.yellowSoft, icon: 'time' },
  week: { label: 'This week', tone: colors.green, soft: colors.greenSoft, icon: 'calendar' },
  later: { label: 'Later', tone: colors.muted, soft: colors.fill, icon: 'calendar-outline' },
};

// Who is late, who is due today, this week and later. Officers see their own members; staff see everyone.
// Members also get SMS reminders automatically: the day before, on the day, and when late. Never a charge.
export default function Repayments() {
  const t = useT();
  const PAY_TO = usePayTo().text;
  const [rows, setRows] = useState<Line[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const load = useCallback(() => supabase.rpc('repayment_watchlist').then(({ data }) => setRows((data as Line[]) ?? [])), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!rows) return <ScrollScreen title={t('Due and late')}><Loading /></ScrollScreen>;
  const today = iso(new Date());
  const week = iso(new Date(Date.now() + 7 * 86400000));
  const bucket = (r: Line): Bucket =>
    r.overdue_minor > 0 ? 'late' : r.next_due_date === today ? 'today' : r.next_due_date && r.next_due_date <= week ? 'week' : 'later';
  const order: Bucket[] = ['late', 'today', 'week', 'later'];
  const sorted = [...rows].sort((a, b) => order.indexOf(bucket(a)) - order.indexOf(bucket(b)) || b.days_late - a.days_late
    || (a.next_due_date ?? '').localeCompare(b.next_due_date ?? ''));
  const of = (b: Bucket) => sorted.filter((r) => bucket(r) === b);
  const amount = (r: Line) => (bucket(r) === 'late' ? r.overdue_minor : r.next_due_minor ?? 0);
  const total = (l: Line[]) => l.reduce((s, r) => s + amount(r), 0);
  const owed = rows.reduce((s, r) => s + r.owed_minor, 0);
  const shown = filter === 'all' ? sorted : of(filter);

  function remind(r: Line) {
    const b = bucket(r);
    const name = (r.member_name ?? '').split(' ')[0] || 'Habari';
    const msg = b === 'late'
      ? t('Habari {name}, your Pesara payment of {amount} ({ref}) was due {n} day(s) ago. There is no extra charge. Please pay to {to}, or call me if you need a new plan.', { name, amount: formatKsh(r.overdue_minor), ref: r.ref, n: r.days_late, to: PAY_TO })
      : b === 'today'
        ? t('Habari {name}, a reminder that your Pesara payment of {amount} ({ref}) is due today. Pay to {to}. Asante.', { name, amount: formatKsh(r.next_due_minor), ref: r.ref, to: PAY_TO })
        : t('Habari {name}, a reminder that your Pesara payment of {amount} ({ref}) is due on {date}. Pay to {to}. Asante.', { name, amount: formatKsh(r.next_due_minor), ref: r.ref, date: formatDate(r.next_due_date), to: PAY_TO });
    Linking.openURL(`https://wa.me/${r.member_phone}?text=${encodeURIComponent(msg)}`);
  }

  return (
    <ScrollScreen title={t('Due and late')} onRefresh={load}>
      <LinearGradient colors={['#11504A', '#0C3D38', '#072B27']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
        <View pointerEvents="none" style={s.ring} />
        <Text style={s.heroLabel}>{t('Still owed on open orders')}</Text>
        <Text style={s.heroAmount} numberOfLines={1} adjustsFontSizeToFit>{formatKsh(owed)}</Text>
        <Text style={s.heroSub}>{rows.length === 1 ? t('1 order being repaid') : t('{n} orders being repaid', { n: rows.length })}</Text>
        <View style={s.heroStats}>
          {(['late', 'today', 'week'] as Bucket[]).map((b) => (
            <Pressable key={b} onPress={() => setFilter(filter === b ? 'all' : b)} style={[s.heroStat, filter === b && s.heroStatOn]} accessibilityRole="button">
              <Text style={[s.heroStatNum, b === 'late' && of(b).length > 0 && { color: '#FFB4AB' }]}>{of(b).length}</Text>
              <Text style={s.heroStatLabel}>{t(BUCKET[b].label)}</Text>
              <Text style={s.heroStatAmt}>{formatKsh(total(of(b)))}</Text>
            </Pressable>
          ))}
        </View>
      </LinearGradient>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filters}>
        {(['all', ...order] as Filter[]).map((f) => {
          const n = f === 'all' ? rows.length : of(f).length;
          const on = filter === f;
          return (
            <Pressable key={f} onPress={() => setFilter(f)} style={[s.filter, on && s.filterOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
              <Text style={[s.filterText, on && { color: '#fff' }]}>{f === 'all' ? t('All') : t(BUCKET[f].label)}</Text>
              <View style={[s.count, on && { backgroundColor: colors.yellow }]}><Text style={s.countText}>{n}</Text></View>
            </Pressable>
          );
        })}
      </ScrollView>

      {rows.length === 0 && <Empty icon="checkmark-done-outline" title={t('No open orders')} body={t('When members have Duka Stock to pay back, they show here.')} />}
      {rows.length > 0 && shown.length === 0 && <Body muted>{t('Nobody in “{bucket}” right now.', { bucket: t(BUCKET[filter as Bucket].label) })}</Body>}

      {shown.map((r) => {
        const b = bucket(r);
        const tone = BUCKET[b];
        return (
          <Card key={r.request_id}>
            <View style={s.top}>
              <Avatar name={r.member_name ?? r.member_phone} size={42} />
              <View style={{ flex: 1 }}>
                <Text style={s.name} numberOfLines={1}>{r.member_name ?? formatKenyanPhone(r.member_phone)}</Text>
                <Text style={s.meta} numberOfLines={1}>{[r.ref, r.officer_name].filter(Boolean).join(' · ')}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[s.amt, { color: b === 'late' ? colors.danger : colors.ink }]}>{formatKsh(amount(r))}</Text>
                <Text style={s.meta}>{t('of {amount} left', { amount: formatKsh(r.owed_minor) })}</Text>
              </View>
            </View>
            <View style={[s.status, { backgroundColor: tone.soft }]}>
              <Ionicons name={tone.icon} size={16} color={tone.tone} />
              <Text style={[s.statusText, { color: tone.tone }]}>
                {b === 'late' ? (r.days_late === 1 ? t('Late 1 day') : t('Late {n} days', { n: r.days_late })) : b === 'today' ? t('Due today') : t('Due {date}', { date: formatDate(r.next_due_date) })}
              </Text>
            </View>
            <View style={s.actions}>
              <Action icon="call" label={t('Call')} onPress={() => Linking.openURL(`tel:+${r.member_phone}`)} />
              <Action icon="logo-whatsapp" label={t('Remind')} onPress={() => remind(r)} />
              <Action icon="cash" label={t('Record pay')} onPress={() => router.push({ pathname: '/officer/express', params: { phone: r.member_phone } })} primary />
            </View>
          </Card>
        );
      })}
      {rows.length > 0 && <Body muted>{t('Members also get an SMS the day before, on the day and when late. Nothing extra is ever charged.')}</Body>}
    </ScrollScreen>
  );
}

function Action({ icon, label, onPress, primary }: { icon: IconName; label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.action, primary && { backgroundColor: colors.green }, pressed && { transform: [{ scale: 0.96 }] }]}>
      <Ionicons name={icon} size={18} color={primary ? colors.yellow : colors.green} />
      <Text style={[s.actionText, primary && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  hero: { borderRadius: radius.xl, padding: 20, gap: 4, overflow: 'hidden' },
  ring: { position: 'absolute', right: -70, top: -70, width: 190, height: 190, borderRadius: 95, borderWidth: 1, borderColor: 'rgba(210,178,124,0.38)' },
  heroLabel: { color: 'rgba(255,255,255,0.72)', fontSize: 13, fontWeight: '600' },
  heroAmount: { color: '#fff', fontSize: 40, lineHeight: 46, fontFamily: fonts.figure, letterSpacing: -0.6, fontVariant: ['lining-nums', 'tabular-nums'] },
  heroSub: { color: 'rgba(255,255,255,0.72)', fontSize: 13 },
  heroStats: { flexDirection: 'row', gap: 8, marginTop: 12 },
  heroStat: { flex: 1, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 16, padding: 10, gap: 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  heroStatOn: { borderColor: colors.yellow, backgroundColor: 'rgba(255,181,48,0.14)' },
  heroStatNum: { color: '#fff', fontSize: 22, fontFamily: fonts.display },
  heroStatLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 11, fontWeight: '700' },
  heroStatAmt: { color: colors.yellow, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  filters: { gap: 8, paddingVertical: 2 },
  filter: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: colors.fill },
  filterOn: { backgroundColor: colors.green },
  filterText: { fontWeight: '700', color: colors.ink, fontSize: 14 },
  count: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.line },
  countText: { fontSize: 11, fontWeight: '800', color: colors.ink },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { fontSize: 16, fontWeight: '800', color: colors.ink },
  meta: { fontSize: 12, color: colors.muted },
  amt: { fontSize: 18, fontFamily: fonts.display, fontVariant: ['tabular-nums'] },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  statusText: { fontSize: 13, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 11, borderRadius: 14, backgroundColor: colors.fill },
  actionText: { fontWeight: '700', color: colors.green, fontSize: 13 },
});
