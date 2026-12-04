// Admin scorecard: the board-level view, laid out the way microfinance and trade-finance
// boards report (portfolio, quality, collections, growth, sustainability, productivity, controls).
// Every figure shows the benchmark it is judged against and a light: on target, watch, act.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';

import { Figure } from '@/components/lux';
import { ErrorText, Heading } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { formatDate, formatKsh as ksh } from '@/lib/money';

// Board figures in whole shillings: cents add noise at this level.
const formatKsh = (minor: number | null | undefined) => ksh(Math.round(Number(minor ?? 0) / 100) * 100);
import { highIsGood, lowIsGood, ratio, type Light } from '@/lib/scorecard';
import { supabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';

type N = number;
export type Scorecard = {
  as_of: string; finance: boolean;
  portfolio: { gross_minor: N; cost_out_minor: N; active_orders: N; active_members: N; avg_order_minor: N | null; funded_all: N; funded_all_minor: N };
  quality: { par1_minor: N; par7_minor: N; par30_minor: N; overdue_minor: N; written_off_12m_minor: N };
  collections: { due_30d_minor: N; paid_30d_minor: N; instalments_30d: N; on_time_30d: N };
  growth: { members: N; new_mtd: N; funded_mtd: N; funded_mtd_minor: N; funded_members: N; repeat_members: N; finished_members?: N; pipeline: N; pipeline_minor: N };
  productivity: { officers: N; top5_minor: N };
  controls: { unsigned: N; no_receipt: N; kyc_incomplete: N; to_confirm: N };
  /** Operations get late shares (percent) instead of the company totals. */
  shares?: { par1: N | null; par7: N | null; par30: N | null; wo: N | null; top5: N | null };
  money: null | { income_mtd_minor: N; costs_mtd_minor: N; staff_mtd_minor: N; markup_30d_minor: N; cash_minor: N; owed_to_staff_minor: N };
};

type Kpi = { label: string; value: string; bench?: string; light?: Light };

const pct = (v: number | null) => (v == null ? '—' : `${v < 10 && v > 0 ? v.toFixed(1) : Math.round(v)}%`);
const LIGHT: Record<Light, { dot: string; word: string }> = {
  good: { dot: colors.good, word: 'On target' },
  warn: { dot: '#D9A21B', word: 'Watch' },
  bad: { dot: colors.danger, word: 'Act now' },
  none: { dot: colors.line, word: 'No data yet' },
};

export function buildSections(s: Scorecard): { title: string; note?: string; kpis: Kpi[] }[] {
  const p = s.portfolio, q = s.quality, c = s.collections, g = s.growth, m = s.money, k = s.controls;
  const sh = s.shares;
  const par30 = sh ? sh.par30 : ratio(q.par30_minor, p.gross_minor), par7 = sh ? sh.par7 : ratio(q.par7_minor, p.gross_minor), par1 = sh ? sh.par1 : ratio(q.par1_minor, p.gross_minor);
  const wo = sh ? sh.wo : ratio(q.written_off_12m_minor, p.gross_minor + q.written_off_12m_minor);
  const coll = ratio(c.paid_30d_minor, c.due_30d_minor), ontime = ratio(c.on_time_30d, c.instalments_30d);
  const finished = g.finished_members ?? 0;
  const repeat = finished > 0 ? ratio(g.repeat_members, finished) : null, top5 = sh ? sh.top5 : ratio(s.productivity.top5_minor, p.gross_minor);
  const perOfficer = s.productivity.officers > 0 ? p.active_members / s.productivity.officers : null;
  const sections: { title: string; note?: string; kpis: Kpi[] }[] = [
    { title: 'Portfolio', kpis: [
      ...(sh ? [{ label: 'Live orders', value: String(p.active_orders), bench: `${p.active_members} members paying` }] : [
        { label: 'Owed to Pesara (outstanding)', value: formatKsh(p.gross_minor), bench: `${p.active_orders} live orders` },
        { label: 'Stock out at cost', value: formatKsh(p.cost_out_minor), bench: `${p.active_members} members paying` }]),
      { label: 'Average order', value: p.avg_order_minor == null ? '—' : formatKsh(p.avg_order_minor), bench: sh ? `${p.funded_all} orders` : `${p.funded_all} orders, ${formatKsh(p.funded_all_minor)} in all` },
      { label: 'Top 5 members\' share', value: pct(top5), bench: 'Benchmark: under 25%', light: lowIsGood(top5, 25, 40) },
    ] },
    { title: 'Portfolio quality', note: 'PAR = share of what is owed on orders with a payment late by that many days', kpis: [
      { label: 'PAR 30', value: pct(par30), bench: 'Benchmark: under 5%', light: lowIsGood(par30, 5, 10) },
      { label: 'PAR 7', value: pct(par7), bench: 'Benchmark: under 5%', light: lowIsGood(par7, 5, 10) },
      { label: 'PAR 1', value: pct(par1), bench: 'Benchmark: under 8%', light: lowIsGood(par1, 8, 15) },
      { label: 'Overdue now', value: formatKsh(q.overdue_minor), bench: `Written off, 12 months: ${pct(wo)} (under 2%)`, light: lowIsGood(wo, 2, 5) },
    ] },
    { title: 'Collections, last 30 days', kpis: [
      { label: 'Collection rate', value: pct(coll), bench: c.due_30d_minor > 0 ? `${formatKsh(c.paid_30d_minor)} of ${formatKsh(c.due_30d_minor)} due · benchmark 95%+` : 'No payments due yet · benchmark 95%+', light: highIsGood(coll, 95, 90) },
      { label: 'Paid on or before the day', value: pct(ontime), bench: `${c.on_time_30d} of ${c.instalments_30d} payments · benchmark 90%+`, light: highIsGood(ontime, 90, 80) },
    ] },
    { title: 'Growth', kpis: [
      { label: 'Members', value: String(g.members), bench: `${g.new_mtd} new this month` },
      { label: 'Funded this month', value: sh ? String(g.funded_mtd) : formatKsh(g.funded_mtd_minor), bench: `${g.funded_mtd} order${g.funded_mtd === 1 ? '' : 's'}` },
      { label: 'Came back for a 2nd order', value: finished > 0 ? pct(repeat) : 'No data yet', bench: finished > 0 ? `${g.repeat_members} of ${finished} who finished an order · target 40%+` : 'Shows once a member finishes paying a first order', light: finished >= 10 ? highIsGood(repeat, 40, 25) : 'none' },
      { label: 'In the pipeline', value: sh ? String(g.pipeline) : formatKsh(g.pipeline_minor), bench: `${g.pipeline} order${g.pipeline === 1 ? '' : 's'} not yet paid out` },
    ] },
  ];
  if (m) {
    const oss = ratio(m.income_mtd_minor, m.costs_mtd_minor);
    const yieldPa = p.gross_minor > 0 ? (m.markup_30d_minor * 12 * 100) / p.gross_minor : null;
    sections.push({ title: 'Sustainability, this month', note: 'Costs include salaries for the month so far', kpis: [
      { label: 'Self-sufficiency (income ÷ costs)', value: pct(oss), bench: 'Benchmark: 100%+', light: highIsGood(oss, 100, 70) },
      { label: 'Income', value: formatKsh(m.income_mtd_minor), bench: `Costs ${formatKsh(m.costs_mtd_minor)} · net ${formatKsh(m.income_mtd_minor - m.costs_mtd_minor)}` },
      { label: 'Portfolio yield, a year', value: pct(yieldPa), bench: 'Markup earned last 30 days × 12 ÷ outstanding' },
      { label: 'Cash in the books', value: formatKsh(m.cash_minor), bench: `Owed to staff ${formatKsh(m.owed_to_staff_minor)}`, light: m.cash_minor < 0 ? 'bad' : 'good' },
    ] });
  }
  sections.push({ title: 'Productivity', kpis: [
    { label: 'Paying members per officer', value: perOfficer == null ? '—' : String(Math.round(perOfficer)), bench: `${s.productivity.officers} active officers · benchmark 100+`, light: highIsGood(perOfficer, 100, 50) },
  ] });
  sections.push({ title: 'Controls', note: 'Each of these should be zero', kpis: [
    { label: 'Paid out, agreement not signed', value: String(k.unsigned), light: k.unsigned === 0 ? 'good' : 'bad' },
    { label: 'Paid out, no wholesaler receipt', value: String(k.no_receipt), light: k.no_receipt === 0 ? 'good' : 'bad' },
    { label: 'Members with ID, selfie or consent missing', value: String(k.kyc_incomplete), light: k.kyc_incomplete === 0 ? 'good' : 'warn' },
    { label: 'Payments waiting to be confirmed', value: String(k.to_confirm), light: k.to_confirm === 0 ? 'good' : 'warn' },
  ] });
  return sections;
}

function Tile({ kpi, width }: { kpi: Kpi; width: string }) {
  const l = LIGHT[kpi.light ?? 'none'];
  return (
    <View style={{ width: width as `${number}%`, backgroundColor: colors.card, borderRadius: 18, padding: 14, gap: 4, borderWidth: 1, borderColor: colors.line }}>
      <Text style={{ fontSize: 12, color: colors.muted, fontWeight: '600', letterSpacing: 0.1 }} numberOfLines={2}>{kpi.label}</Text>
      <Figure value={kpi.value} size={27} />
      {kpi.bench ? <Text style={{ fontSize: 11.5, color: colors.muted, lineHeight: 16 }}>{kpi.bench}</Text> : null}
      {kpi.light && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }} accessibilityLabel={`Status: ${l.word}`}>
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: l.dot }} />
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: kpi.light === 'bad' ? colors.danger : kpi.light === 'good' ? colors.good : colors.muted }}>{l.word}</Text>
        </View>
      )}
    </View>
  );
}

/** One section: its title and a one-line verdict. Sections that are all on target stay folded, so the
 *  page opens on what needs attention; tap any section to see its figures. */
function Section({ sec, width }: { sec: ReturnType<typeof buildSections>[number]; width: string }) {
  const bad = sec.kpis.filter((k) => k.light === 'bad').length;
  const warn = sec.kpis.filter((k) => k.light === 'warn').length;
  const [open, setOpen] = useState(bad > 0 || warn > 0);
  const verdict = bad ? `${bad} to act on` : warn ? `${warn} to watch` : sec.kpis.every((k) => !k.light || k.light === 'none') ? 'No data yet' : 'All on target';
  const dot = bad ? colors.danger : warn ? '#D9A21B' : verdict === 'No data yet' ? colors.line : colors.good;
  return (
    <View style={{ gap: 10 }}>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line }}>
        <Text style={{ flex: 1, fontFamily: fonts.display, fontSize: 15.5, color: colors.ink }}>{sec.title}</Text>
        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: dot }} />
        <Text style={{ fontSize: 12.5, fontWeight: '600', color: bad ? colors.danger : colors.muted }}>{verdict}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.muted} />
      </Pressable>
      {open && sec.note ? <Text style={{ fontSize: 12, color: colors.muted, marginTop: -4 }}>{sec.note}</Text> : null}
      {open && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {sec.kpis.map((k) => <Tile key={k.label} kpi={k} width={width} />)}
        </View>
      )}
    </View>
  );
}

export function ScorecardPanel() {
  const [s, setS] = useState<Scorecard | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { width } = useWindowDimensions();
  const cols = width >= 1100 ? 4 : width >= 700 ? 3 : 2;
  const w = `${Math.floor(100 / cols) - 2}%`;
  useFocusEffect(useCallback(() => {
    supabase.rpc('admin_scorecard').then(({ data, error }) => { if (error) setErr(friendlyError(error)); else { setErr(null); setS(data as Scorecard); } });
  }, []));
  if (err) return <ErrorText>{err}</ErrorText>;
  if (!s) return null;
  const sections = buildSections(s);
  const flags = sections.flatMap((x) => x.kpis).filter((k) => k.light === 'bad').length;
  return (
    <View style={{ gap: 4 }}>
      <Heading>{`Scorecard · ${formatDate(s.as_of)}${flags ? ` · ${flags} to act on` : ''}`}</Heading>
      {sections.map((sec) => <Section key={sec.title} sec={sec} width={w} />)}
    </View>
  );
}
