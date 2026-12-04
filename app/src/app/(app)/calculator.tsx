import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Platform, Pressable, Share, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { Button, Card, Heading, ScrollScreen } from '@/components/ui';
import { planQuote, type PlanTerms } from '@/lib/express';
import { MAINTENANCE_MINOR, PASSBOOK_MINOR, REGISTRATION_MINOR } from '@/lib/joining-fees';
import { formatDate, formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius, shadow } from '@/theme';
import { useT } from '@/lib/i18n';
import { usePayTo } from '@/lib/pay-to';
import { dateLocale } from '@/lib/lang-state';

const REGISTRATION = REGISTRATION_MINOR;
// Quick amounts that make sense for each product.
const QUICK: Record<string, number[]> = {
  duka_stock: [5000, 10000, 15000, 20000, 30000, 50000],
  school_fees: [5000, 10000, 20000, 30000, 50000],
  asset: [20000, 30000, 50000, 100000],
  boda: [200000, 250000, 280000, 350000],
};
type Plan = PlanTerms & { code: string; product_code: string; name: string };
type Product = { code: string; name: string };
// Until the plans load, the usual 30-day Duka Stock plan.
const FALLBACK: Plan = { code: 'duka_30', product_code: 'duka_stock', name: '30 days · 4 weekly payments · 12%', weeks: 4, markup_bps: 1200, deposit_bps: 1500 };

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
  const [plans, setPlans] = useState<Plan[]>([FALLBACK]);
  const [products, setProducts] = useState<Product[]>([]);
  const [product, setProduct] = useState('duka_stock');
  const [planCode, setPlanCode] = useState('duka_30');
  useEffect(() => {
    supabase.from('financing_plans').select('code, product_code, name, weeks, markup_bps, deposit_bps').eq('active', true).eq('staff_only', false).order('sort')
      .then(({ data }) => { if (data?.length) setPlans(data as Plan[]); });
    supabase.from('financing_products').select('code, name').eq('active', true).order('sort')
      .then(({ data }) => setProducts((data as Product[]) ?? []));
  }, []);
  const productPlans = plans.filter((p) => p.product_code === product);
  const plan = productPlans.find((p) => p.code === planCode) ?? productPlans[0] ?? FALLBACK;
  const productName = products.find((p) => p.code === plan.product_code)?.name ?? 'Duka Stock';
  const shownProducts = products.filter((p) => plans.some((x) => x.product_code === p.code));
  function pickProduct(code: string) {
    setProduct(code);
    const first = plans.find((p) => p.product_code === code);
    if (first) setPlanCode(first.code);
    const amounts = QUICK[code] ?? QUICK.duka_stock;
    if (!amounts.includes(shillings)) setAmount(amounts[Math.min(1, amounts.length - 1)]);
  }
  const [firstOrder, setFirstOrder] = useState(true);
  const [fee, setFee] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const cost = shillings * 100;
  const valid = shillings >= 1000;
  const q = valid ? planQuote(cost, plan) : null;
  const dates = useMemo(() => paymentDates(plan.weeks), [plan.weeks]);
  const [allWeeks, setAllWeeks] = useState(false);

  useEffect(() => {
    if (!q) { setFee(null); return; }
    let live = true;
    supabase.rpc('processing_fee_for', { p_product: plan.product_code, p_amount_minor: q.financed }).then(({ data }) => { if (live) setFee(data == null ? null : Number(data)); });
    return () => { live = false; };
  }, [q?.financed, plan.product_code]); // eslint-disable-line react-hooks/exhaustive-deps

  const reg = firstOrder ? REGISTRATION : 0;
  const upfront = q && fee != null ? q.deposit + fee + reg : null;
  const sameWeekly = q ? q.weekly.every((w) => w === q.weekly[0]) : true;
  // The monthly membership fee runs while the order runs: one per started month.
  const months = Math.max(1, Math.ceil((plan.weeks * 7) / 30));
  const monthly = months * MAINTENANCE_MINOR;
  const allIn = q && upfront != null ? upfront + q.price + monthly : null;

  function setAmount(sh: number) {
    const v = Math.max(0, Math.min(1000000, Math.round(sh)));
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
    if (!q || upfront == null || fee == null || allIn == null) return '';
    const L = (label: string, v: number) => `${label}: ${formatKsh(v)}`;
    return [
      t('Pesara {product}: {cost}', { product: t(productName), cost: formatKsh(cost) }),
      '',
      t('Today'),
      ...(reg ? [L(t('Registration (must be paid, once)'), reg)] : []),
      L(t('Deposit ({pct}%)', { pct: plan.deposit_bps / 100 }), q.deposit),
      L(t('Processing fee'), fee),
      L(t('Total today'), upfront),
      '',
      t('Then {n} weekly payments of {weekly}, every 7 days from {date}. Fixed price {price}.', { n: q.weeks, weekly: formatKsh(q.weekly[0]), date: formatDate(dates[0]), price: formatKsh(q.price) }),
      `${L(t('Monthly membership fee ({n} × KSh 200)', { n: months }), monthly)} (${t('pay with today\'s payment or any time within the month')})`,
      '',
      L(t('Everything together'), allIn),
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

      {shownProducts.length > 1 && (
        <View style={s.quickRow}>
          {shownProducts.map((p) => (
            <Pressable key={p.code} onPress={() => pickProduct(p.code)} style={[s.quick, product === p.code && s.quickOn]} accessibilityRole="button" accessibilityState={{ selected: product === p.code }}>
              <Text style={[s.quickText, product === p.code && { color: '#fff' }]}>{t(p.name)}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <Card>
        <Text style={s.label}>{product === 'duka_stock' ? t('Stock amount') : t('Amount')}</Text>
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
          {(QUICK[product] ?? QUICK.duka_stock).map((v) => (
            <Pressable key={v} onPress={() => setAmount(v)} style={[s.quick, shillings === v && s.quickOn]} accessibilityRole="button">
              <Text style={[s.quickText, shillings === v && { color: '#fff' }]}>{v >= 1000 ? `${v / 1000}k` : v}</Text>
            </Pressable>
          ))}
        </View>
      </Card>

      <View style={[s.planRow, { flexWrap: 'wrap' }]}>
        {productPlans.map((p) => {
          const on = p.code === plan.code;
          const preview = valid ? planQuote(cost, p) : null;
          return (
            <Pressable key={p.code} onPress={() => { setPlanCode(p.code); setCopied(false); }} accessibilityRole="radio" accessibilityState={{ selected: on }} style={[s.plan, on && s.planOn, { minWidth: '46%' }]}>
              <View style={s.planTop}>
                <Text style={[s.planTitle, on && { color: '#fff' }]}>{t('{n} weeks', { n: p.weeks })}</Text>
                <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? colors.yellow : colors.muted} />
              </View>
              <Text style={[s.planSub, on && { color: 'rgba(255,255,255,0.7)' }]}>{t('{pct}% markup · {dep}% deposit', { pct: p.markup_bps / 100, dep: p.deposit_bps / 100 })}</Text>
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
          <Heading>{t('1. Today, before the stock is bought')}</Heading>
          <Card>
            {reg > 0 && <Line label={t('Registration (must be paid, once)')} value={formatKsh(reg)} />}
            <Line label={t('Deposit ({pct}%)', { pct: plan.deposit_bps / 100 })} value={formatKsh(q.deposit)} />
            <Line label={t('Processing fee')} value={fee == null ? '…' : formatKsh(fee)} />
            <View style={s.rule} />
            <Line label={t('Total today')} value={upfront == null ? '…' : formatKsh(upfront)} strong />
          </Card>

          <Text style={s.foot}>{t('Passbook KSh {n}, only if they want one.', { n: PASSBOOK_MINOR / 100 })}</Text>
          <Heading>{t('2. Every week, after the stock is bought')}</Heading>
          <Card>
            {(allWeeks ? q.weekly : q.weekly.slice(0, 6)).map((w, i) => (
              <View key={i} style={s.tl}>
                <View style={s.tlDotCol}>
                  <View style={[s.tlDot, i === 0 && { backgroundColor: colors.yellow }]} />
                  {i < (allWeeks ? q.weekly.length : Math.min(6, q.weekly.length)) - 1 && <View style={s.tlLine} />}
                </View>
                <View style={{ flex: 1, paddingBottom: 14 }}>
                  <Text style={s.rowTitle}>{t('Week {n}', { n: i + 1 })}</Text>
                  <Text style={s.rowSub}>{new Date(dates[i] + 'T00:00').toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</Text>
                </View>
                <Text style={s.tlAmount}>{formatKsh(w)}</Text>
              </View>
            ))}
            {q.weekly.length > 6 && (
              <Pressable onPress={() => setAllWeeks(!allWeeks)} accessibilityRole="button">
                <Text style={{ color: colors.green, fontWeight: '700', paddingBottom: 6 }}>{allWeeks ? t('Show fewer') : t('Show all {n} weeks', { n: q.weekly.length })}</Text>
              </Pressable>
            )}
            <View style={s.rule} />
            <Line label={t('Pesara finances')} value={formatKsh(q.financed)} />
            <Line label={t('Markup ({pct}%)', { pct: plan.markup_bps / 100 })} value={formatKsh(q.markup)} />
            <Line label={t('Fixed price, never more')} value={formatKsh(q.price)} strong />
          </Card>

          <Heading>{t('3. Every month while they are a member')}</Heading>
          <Card>
            <Line label={t('Monthly membership fee')} value={t('KSh 200 a month')} />
            <Line label={months === 1 ? t('During this order (1 month)') : t('During this order ({n} months)', { n: months })} value={formatKsh(monthly)} />
            <Text style={s.foot}>{t('Can be paid with today\'s payment, or separately any time within the month.')}</Text>
          </Card>

          <Heading>{t('Everything together')}</Heading>
          <Card style={{ backgroundColor: colors.green }}>
            <AllLine label={t('For stock worth')} value={formatKsh(cost)} />
            <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.15)', marginVertical: 6 }} />
            <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '700' }}>{t('The client pays')}</Text>
            {reg > 0 && <AllLine label={t('Registration')} value={formatKsh(reg)} />}
            <AllLine label={t('Deposit')} value={formatKsh(q.deposit)} />
            <AllLine label={t('Processing fee')} value={fee == null ? '…' : formatKsh(fee)} />
            <AllLine label={t('Weekly payments ({n} × {w})', { n: q.weeks, w: formatKsh(q.weekly[0]) })} value={formatKsh(q.price)} />
            <AllLine label={t('Monthly fees')} value={formatKsh(monthly)} />
            <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.15)', marginVertical: 6 }} />
            <AllLine label={t('Client pays in all')} value={allIn == null ? '…' : formatKsh(allIn)} strong />
            <AllLine label={t('of which Pesara profit')} value={formatKsh(q.markup)} />
            <AllLine label={t('and fees')} value={fee == null ? '…' : formatKsh(fee + reg + monthly)} />
          </Card>
          <Text style={s.foot}>{t('First payment 7 days after payout, then weekly. No late charges. Pay to {to}.', { to: PAY_TO })}</Text>

          <Button label={t('Send on WhatsApp')} icon="logo-whatsapp" onPress={share} disabled={upfront == null} />
          <Button label={copied ? t('Copied') : t('Copy the message')} variant="ghost" icon={copied ? 'checkmark' : 'copy-outline'} onPress={copy} disabled={upfront == null} />
        </>
      )}
    </ScrollScreen>
  );
}

function AllLine({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 4 }}>
      <Text style={{ color: strong ? '#fff' : 'rgba(255,255,255,0.75)', fontSize: strong ? 16 : 14.5, fontWeight: strong ? '800' : '500', flex: 1 }}>{label}</Text>
      <Text style={{ color: strong ? colors.yellow : '#fff', fontSize: strong ? 20 : 15, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{value}</Text>
    </View>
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
