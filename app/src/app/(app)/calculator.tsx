import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Platform, Pressable, Share, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { Button, Card, Heading, ScrollScreen } from '@/components/ui';
import { EXPRESS_PLANS, expressQuote, type ExpressPlan } from '@/lib/express';
import { formatDate, formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius, shadow } from '@/theme';
import { useT } from '@/lib/i18n';
import { usePayTo } from '@/lib/pay-to';
import { dateLocale } from '@/lib/lang-state';

const REGISTRATION = 60000;
const QUICK = [5000, 10000, 15000, 20000, 30000, 50000];
const PLAN_TEXT: Record<'duka_14' | 'duka_30', { title: string; sub: string }> = {
  duka_30: { title: '1 month', sub: '4 weekly · 12%' },
  duka_14: { title: '2 weeks', sub: '2 weekly · 10%' },
};

// Same rule as the server: the first payment 7 days after the stock is paid for, then every 7 days.
function paymentDates(weeks: number, from = new Date()) {
  return Array.from({ length: weeks }, (_, i) => {
    const x = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 7 * (i + 1));
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  });
}

export default function Calculator() {
  const t = useT();
  const PAY_TO = usePayTo().text;
  const [shillings, setShillings] = useState(15000);
  const [text, setText] = useState('15,000');
  const [plan, setPlan] = useState<ExpressPlan>('duka_30');
  const [firstOrder, setFirstOrder] = useState(true);
  const [fee, setFee] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const cost = shillings * 100;
  const valid = shillings >= 1000;
  const q = valid ? expressQuote(cost, plan) : null;
  const other = valid ? expressQuote(cost, plan === 'duka_30' ? 'duka_14' : 'duka_30') : null;
  const dates = useMemo(() => paymentDates(EXPRESS_PLANS[plan].weeks), [plan]);

  useEffect(() => {
    if (!q) { setFee(null); return; }
    let live = true;
    supabase.rpc('processing_fee_quote', { p_amount_minor: q.financed }).then(({ data }) => { if (live) setFee(data == null ? null : Number(data)); });
    return () => { live = false; };
  }, [q?.financed]); // eslint-disable-line react-hooks/exhaustive-deps

  const reg = firstOrder ? REGISTRATION : 0;
  const upfront = q && fee != null ? q.deposit + fee + reg : null;
  const sameWeekly = q ? q.weekly.every((w) => w === q.weekly[0]) : true;

  function setAmount(sh: number) {
    const v = Math.max(0, Math.min(200000, Math.round(sh)));
    setShillings(v);
    setText(v ? v.toLocaleString('en-KE') : '');
    setCopied(false);
  }
  function onType(input: string) {
    const digits = input.replace(/[^0-9]/g, '');
    setText(digits ? Number(digits).toLocaleString('en-KE') : '');
    setShillings(Number(digits || 0));
    setCopied(false);
  }

  function message() {
    if (!q || upfront == null || fee == null) return '';
    return [
      t('Pesara Duka Stock: {cost} of stock for your duka', { cost: formatKsh(cost) }),
      `${t('Pay now: {upfront} (deposit {deposit} + processing fee {fee}', { upfront: formatKsh(upfront), deposit: formatKsh(q.deposit), fee: formatKsh(fee) })}${reg ? ` + ${t('registration {reg}', { reg: formatKsh(reg) })}` : ''})`,
      t('Then {n} weekly payments of {weekly}, every 7 days from {date}. Fixed price {price}.', { n: q.weeks, weekly: formatKsh(q.weekly[0]), date: formatDate(dates[0]), price: formatKsh(q.price) }),
      t('No extra charge for paying late. Pay to {to}.', { to: PAY_TO }),
    ].join('\n');
  }
  async function share() {
    const msg = message();
    if (!msg) return;
    if (Platform.OS === 'web') await Linking.openURL(`https://wa.me/?text=${encodeURIComponent(msg)}`);
    else await Share.share({ message: msg });
  }
  async function copy() {
    const msg = message();
    if (!msg) return;
    try { await navigator.clipboard.writeText(msg); setCopied(true); } catch { await Share.share({ message: msg }); }
  }

  return (
    <ScrollScreen title={t('Price calculator')}>
      {/* The answer first: what she pays today, then each week. */}
      <LinearGradient colors={['#11504A', '#0C3D38', '#072B27']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
        <View pointerEvents="none" style={s.ring} />
        <Text style={s.heroLabel}>{t('Pays now')}</Text>
        <Text style={s.heroAmount} adjustsFontSizeToFit numberOfLines={1}>{upfront == null ? (valid ? '…' : 'KSh 0') : formatKsh(upfront)}</Text>
        <Text style={s.heroSub}>
          {q ? (sameWeekly ? t('then {n} × {weekly} every week', { n: q.weeks, weekly: formatKsh(q.weekly[0]) }) : t('then {n} × about {weekly} every week', { n: q.weeks, weekly: formatKsh(q.weekly[0]) })) : t('Enter at least KSh 1,000 of stock')}
        </Text>
        {q && (
          <View style={s.heroChips}>
            <View style={s.chip}><Text style={s.chipText}>{t('Stock {amount}', { amount: formatKsh(cost) })}</Text></View>
            <View style={s.chip}><Text style={s.chipText}>{t('Pays back {amount}', { amount: formatKsh(q.price) })}</Text></View>
          </View>
        )}
      </LinearGradient>

      <Card>
        <Text style={s.label}>{t('Stock amount')}</Text>
        <View style={s.amountRow}>
          <Pressable onPress={() => setAmount(shillings - 1000)} style={s.step} accessibilityLabel={t('Less 1,000')} hitSlop={6}>
            <Ionicons name="remove" size={22} color={colors.green} />
          </Pressable>
          <View style={s.amountBox}>
            <Text style={s.ksh}>KSh</Text>
            <TextInput value={text} onChangeText={onType} keyboardType="number-pad" style={s.amountInput} accessibilityLabel={t('Stock amount in shillings')} placeholder="0" placeholderTextColor="#9AA8A2" />
          </View>
          <Pressable onPress={() => setAmount(shillings + 1000)} style={s.step} accessibilityLabel={t('Add 1,000')} hitSlop={6}>
            <Ionicons name="add" size={22} color={colors.green} />
          </Pressable>
        </View>
        <View style={s.quickRow}>
          {QUICK.map((v) => (
            <Pressable key={v} onPress={() => setAmount(v)} style={[s.quick, shillings === v && s.quickOn]} accessibilityRole="button">
              <Text style={[s.quickText, shillings === v && { color: '#fff' }]}>{v >= 1000 ? `${v / 1000}k` : v}</Text>
            </Pressable>
          ))}
        </View>
      </Card>

      <View style={s.planRow}>
        {(['duka_30', 'duka_14'] as ('duka_14' | 'duka_30')[]).map((p) => {
          const on = plan === p;
          const preview = p === plan ? q : other;
          return (
            <Pressable key={p} onPress={() => setPlan(p)} accessibilityRole="radio" accessibilityState={{ selected: on }} style={[s.plan, on && s.planOn]}>
              <View style={s.planTop}>
                <Text style={[s.planTitle, on && { color: '#fff' }]}>{t(PLAN_TEXT[p].title)}</Text>
                <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? colors.yellow : colors.muted} />
              </View>
              <Text style={[s.planSub, on && { color: 'rgba(255,255,255,0.7)' }]}>{t(PLAN_TEXT[p].sub)}</Text>
              {preview && <Text style={[s.planWeekly, on && { color: '#fff' }]}>{t('{amount}/wk', { amount: formatKsh(preview.weekly[0]) })}</Text>}
            </Pressable>
          );
        })}
      </View>

      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={s.rowTitle}>{t('First order')}</Text>
          <Text style={s.rowSub}>{t('Adds the one-off KSh 600 registration to what she pays now')}</Text>
        </View>
        <Switch value={firstOrder} onValueChange={(v) => { setFirstOrder(v); setCopied(false); }}
          trackColor={{ true: colors.green, false: colors.line }} thumbColor="#fff" accessibilityLabel={t('First order')} />
      </Card>

      {q && (
        <>
          <Heading>{t('Pay now')}</Heading>
          <Card>
            <Line label={t('Deposit (15% of stock)')} value={formatKsh(q.deposit)} />
            <Line label={t('Processing fee')} value={fee == null ? '…' : formatKsh(fee)} />
            {reg > 0 && <Line label={t('Registration (first order only)')} value={formatKsh(reg)} />}
            <View style={s.rule} />
            <Line label={t('Total today')} value={upfront == null ? '…' : formatKsh(upfront)} strong />
          </Card>

          <Heading>{t('Every week')}</Heading>
          <Card>
            {q.weekly.map((w, i) => (
              <View key={i} style={s.tl}>
                <View style={s.tlDotCol}>
                  <View style={[s.tlDot, i === 0 && { backgroundColor: colors.yellow }]} />
                  {i < q.weekly.length - 1 && <View style={s.tlLine} />}
                </View>
                <View style={{ flex: 1, paddingBottom: i < q.weekly.length - 1 ? 14 : 0 }}>
                  <Text style={s.rowTitle}>{t('Week {n}', { n: i + 1 })}</Text>
                  <Text style={s.rowSub}>{new Date(dates[i] + 'T00:00').toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</Text>
                </View>
                <Text style={s.tlAmount}>{formatKsh(w)}</Text>
              </View>
            ))}
            <View style={s.rule} />
            <Line label={t('Pesara finances')} value={formatKsh(q.financed)} />
            <Line label={t('Markup ({pct}%)', { pct: EXPRESS_PLANS[plan].markupBps / 100 })} value={formatKsh(q.markup)} />
            <Line label={t('Fixed price, never more')} value={formatKsh(q.price)} strong />
          </Card>
          <Text style={s.foot}>{t('Dates assume the stock is paid for today: the first payment is 7 days after, then every 7 days. No extra charge for paying late. Pay to {to}.', { to: PAY_TO })}</Text>

          <Button label={t('Send on WhatsApp')} icon="logo-whatsapp" onPress={share} disabled={upfront == null} />
          <Button label={copied ? t('Copied') : t('Copy the message')} variant="ghost" icon={copied ? 'checkmark' : 'copy-outline'} onPress={copy} disabled={upfront == null} />
        </>
      )}
    </ScrollScreen>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={s.line}>
      <Text style={[s.lineLabel, strong && { color: colors.ink, fontWeight: '800' }]}>{label}</Text>
      <Text style={[s.lineValue, strong && { fontFamily: fonts.display, fontSize: 18 }]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  hero: { borderRadius: radius.xl, padding: 22, gap: 6, overflow: 'hidden' },
  ring: { position: 'absolute', right: -70, top: -70, width: 190, height: 190, borderRadius: 95, borderWidth: 1, borderColor: 'rgba(210,178,124,0.38)' },
  heroLabel: { color: 'rgba(255,255,255,0.72)', fontSize: 13, fontWeight: '600' },
  heroAmount: { color: '#fff', fontSize: 48, lineHeight: 54, fontFamily: fonts.figure, letterSpacing: -0.8, fontVariant: ['lining-nums', 'tabular-nums'] },
  heroSub: { color: colors.yellow, fontSize: 16, fontFamily: fonts.displayMedium },
  heroChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  chip: { backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  label: { fontSize: 13, fontWeight: '700', color: colors.muted },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  step: { width: 48, height: 48, borderRadius: 16, backgroundColor: colors.greenSoft, alignItems: 'center', justifyContent: 'center' },
  amountBox: { flex: 1, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 6, backgroundColor: colors.fill, borderRadius: 16, paddingVertical: 8, paddingHorizontal: 10 },
  ksh: { fontSize: 16, color: colors.muted, fontWeight: '700' },
  amountInput: { fontSize: 30, fontFamily: fonts.display, color: colors.ink, minWidth: 90, textAlign: 'center', padding: 0 },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quick: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.fill },
  quickOn: { backgroundColor: colors.green },
  quickText: { fontWeight: '800', color: colors.green, fontSize: 14 },
  planRow: { flexDirection: 'row', gap: 10 },
  plan: { flex: 1, backgroundColor: colors.card, borderRadius: radius.lg, padding: 16, gap: 4, borderWidth: 2, borderColor: 'transparent', ...shadow },
  planOn: { backgroundColor: colors.green, borderColor: colors.yellow },
  planTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  planTitle: { fontSize: 18, fontFamily: fonts.display, color: colors.ink },
  planSub: { fontSize: 12, color: colors.muted, fontWeight: '600' },
  planWeekly: { fontSize: 15, fontWeight: '800', color: colors.green, marginTop: 6, fontVariant: ['tabular-nums'] },
  rowTitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  rowSub: { fontSize: 13, color: colors.muted },
  rule: { height: 1, backgroundColor: colors.line, marginVertical: 4 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 3 },
  lineLabel: { fontSize: 15, color: colors.muted, flex: 1 },
  lineValue: { fontSize: 15, color: colors.ink, fontWeight: '700', fontVariant: ['tabular-nums'] },
  tl: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  tlDotCol: { alignItems: 'center', width: 14, paddingTop: 4 },
  tlDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.green },
  tlLine: { width: 2, flex: 1, minHeight: 28, backgroundColor: colors.line, marginTop: 2 },
  tlAmount: { fontSize: 16, fontFamily: fonts.display, color: colors.ink, fontVariant: ['tabular-nums'] },
  foot: { fontSize: 12, color: colors.muted, lineHeight: 17 },
});
