// Admin → Performance: how repayments, officers, members, money, groups and compliance are doing.
import { router, useFocusEffect } from 'expo-router';
import { LeadFunnel } from '@/components/lead-funnel';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Stat } from '@/components/admin-panels';
import { BusinessHealth } from '@/components/business-health';
import { Leaderboard } from '@/components/leaderboard';
import { SadaqahAdmin } from '@/components/sadaqah-admin';
import { MonthlyPanel } from '@/components/monthly-panel';
import { Body, Card, Heading, Loading, Pill, ProgressBar, Row, Segmented } from '@/components/ui';
import { formatDate, formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type N = number;
type Report = {
  as_of: string; weeks: N; finance: boolean;
  repayment: {
    due_n: N; on_time_n: N; late_paid_n: N; unpaid_n: N; due_minor: N; paid_on_due_minor: N; next_7_days_minor: N;
    weekly: { week: string; due_n: N; on_time_n: N; due_minor: N; unpaid_minor: N }[];
    portfolio_minor?: N; par1_share?: N | null; par7_share?: N | null; par30_share?: N | null; open_orders: N; par1_minor: N; par7_minor: N; par30_minor: N; overdue_minor: N;
    late_ever: N; recovered: N; written_off_n: N; written_off_minor: N; collected_7d_minor: N;
  };
  officers: {
    name: string | null; phone: string; signed_up: boolean; registered: N; paid_registration: N; approved: N;
    collected_minor: N; pending_minor: N; facilitation_minor: N; cost_per_paying_member_minor: N | null;
    clients_due_minor: N; clients_paid_minor: N; late_clients: N; overdue_minor: N;
  }[];
  members: {
    members: N; approved: N; with_order: N; one_order: N; two_orders: N; three_plus: N;
    avg_days_to_first_order: N | null; avg_days_between_orders: N | null;
    avg_order_minor: N | null; avg_first_order_minor: N | null; avg_second_order_minor: N | null; avg_later_order_minor: N | null;
    approved_no_order: N; blocked: N; quiet_60_days: N;
  };
  money: null | {
    income: { markup_earned_minor: N; processing_minor: N; registration_minor: N; books_minor: N; maintenance_minor: N };
    costs: { sms_minor: N; facilitation_minor: N; charges_minor: N; written_off_minor: N };
    orders_funded: N; lent_minor: N; earn_per_order_minor: N | null; paying_members: N; cost_per_paying_member_minor: N | null;
    owed_to_staff_minor: N; kcb_minor: N; mpesa_minor: N; cash_minor: N; deferred_markup_minor: N; receivable_minor: N;
    weekly: { week: string; lent_minor: N; collected_minor: N }[];
  };
  groups: { id: string; name: string; area: string | null; officer_phone: string | null; officer_name: string | null; members: N; on_app: N; orders: N; outstanding_minor: N; overdue_minor: N; late_members: N }[];
  areas: { area: string; members: N; orders: N; outstanding_minor: N; overdue_minor: N }[];
  compliance: {
    orders_funded: N; orders_without_receipt: N; missing_receipts: { id: string; ref: string; name: string | null; cost_minor: N; paid_at: string }[];
    complaints_open: N; complaints_resolved: N; avg_days_to_resolve: N | null; members: N; members_consented: N;
  };
};

const pct = (part: N, whole: N) => (whole > 0 ? `${Math.round((Number(part) / Number(whole)) * 100)}%` : '—');
// Operations get the share from the server instead of the total owed.
const share = (part: N, whole: N | undefined, given: N | null | undefined) => (whole != null ? pct(part, whole) : given == null ? '—' : `${given}%`);
const days = (d: N | null) => (d == null ? '—' : `${d} day${Number(d) === 1 ? '' : 's'}`);
const ksh = (m: N | null) => (m == null ? '—' : formatKsh(Number(m)));
const who = (name: string | null, phone: string | null) => name ?? (phone ? formatKenyanPhone(phone) : '—');

export function PerformancePanel() {
  const [weeks, setWeeks] = useState<'4' | '8' | '13'>('8');
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    supabase.rpc('performance_report', { p_weeks: Number(weeks) }).then(({ data, error }) => {
      if (error) setErr(error.message); else { setErr(null); setR(data as Report); }
    });
  }, [weeks]));

  if (err) return <Body muted>{err}</Body>;
  if (!r) return <Loading />;
  const p = r.repayment;
  const m = r.members;

  return (
    <>
      <Leaderboard />
      <LeadFunnel />
      {r.finance && <BusinessHealth />}
      {r.finance && <SadaqahAdmin />}
      <MonthlyPanel />
      <Heading>Week by week</Heading>
      <Segmented label="Weekly figures for the last" value={weeks} onChange={setWeeks}
        options={[{ value: '4', label: '4 weeks' }, { value: '8', label: '8 weeks' }, { value: '13', label: '3 months' }]} />

      <Heading>Repayments</Heading>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Stat dark icon="checkmark-done" label="Paid on time" value={pct(p.on_time_n, p.due_n)}
          note={p.due_n ? `${p.on_time_n} of ${p.due_n} weekly payments due so far` : 'No payments have fallen due yet'} />
        {p.portfolio_minor != null
          ? <Stat dark icon="wallet" label="Still owed to Pesara" value={ksh(p.portfolio_minor)} note={`${p.open_orders} open orders`} />
          : <Stat dark icon="cube" label="Open orders" value={String(p.open_orders)} note="Being paid back now" />}
        <Stat icon="alert-circle" label="Owed on late orders" value={share(p.par1_minor, p.portfolio_minor, p.par1_share)} note={`${ksh(p.par1_minor)} on orders 1+ day late`} />
        <Stat icon="calendar" label="Due in the next 7 days" value={ksh(p.next_7_days_minor)} note={`${ksh(p.collected_7d_minor)} collected in the last 7 days`} />
      </View>
      <Card>
        <Row label="Late more than 7 days" value={`${ksh(p.par7_minor)} · ${share(p.par7_minor, p.portfolio_minor, p.par7_share)}`} />
        <Row label="Late more than 30 days" value={`${ksh(p.par30_minor)} · ${share(p.par30_minor, p.portfolio_minor, p.par30_share)}`} />
        <Row label="Overdue amount right now" value={ksh(p.overdue_minor)} />
        <Row label="Paid late, then caught up" value={`${p.recovered} of ${p.late_ever} orders that were ever late`} />
        <Row label="Written off" value={`${p.written_off_n} · ${ksh(p.written_off_minor)}`} />
      </Card>
      {p.weekly.length > 0 && (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.ink }}>On time, week by week</Text>
          {p.weekly.map((w) => (
            <View key={w.week} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Body muted>{`Week of ${formatDate(w.week)}`}</Body>
                <Body>{`${pct(w.on_time_n, w.due_n)} · ${w.on_time_n}/${w.due_n}`}</Body>
              </View>
              <ProgressBar value={w.due_n ? w.on_time_n / w.due_n : 0} />
            </View>
          ))}
        </Card>
      )}

      <Heading>Field officers</Heading>
      {r.officers.length === 0 && <Body muted>No officer activity yet.</Body>}
      {r.officers.map((o) => (
        <Card key={o.phone}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontWeight: '800', color: colors.ink, flex: 1 }}>{who(o.name, o.phone)}</Text>
            {o.late_clients > 0 ? <Pill label={`${o.late_clients} late`} tone="bad" /> : !o.signed_up ? <Pill label="Not on the app" tone="warn" /> : null}
          </View>
          <Row label="Members registered" value={`${o.registered} · ${o.paid_registration} paid · ${o.approved} approved`} />
          <Row label="Money brought in" value={`${ksh(o.collected_minor)}${Number(o.pending_minor) ? ` (+${ksh(o.pending_minor)} to check)` : ''}`} />
          <Row label="Clients' payments due so far" value={o.clients_due_minor ? `${ksh(o.clients_paid_minor)} of ${ksh(o.clients_due_minor)} · ${pct(o.clients_paid_minor, o.clients_due_minor)}` : '—'} />
          {Number(o.overdue_minor) > 0 && <Row label="Overdue with their clients" value={ksh(o.overdue_minor)} />}
          {r.finance && <Row label="Facilitation paid" value={`${ksh(o.facilitation_minor)}${o.cost_per_paying_member_minor != null ? ` · ${ksh(o.cost_per_paying_member_minor)} per paying member` : ''}`} />}
        </Card>
      ))}

      <Heading>Members and repeat orders</Heading>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Stat icon="repeat" label="Came back for more" value={pct(m.two_orders + m.three_plus, m.with_order)} note={`${m.two_orders + m.three_plus} of ${m.with_order} who ordered`} />
        <Stat icon="cube" label="Average order" value={ksh(m.avg_order_minor)} />
      </View>
      <Card>
        <Row label="Members on the app" value={`${m.members} · ${m.approved} approved`} />
        <Row label="Orders per member" value={`1: ${m.one_order} · 2: ${m.two_orders} · 3+: ${m.three_plus}`} />
        <Row label="Signing up to first order" value={days(m.avg_days_to_first_order)} />
        <Row label="Time between orders" value={days(m.avg_days_between_orders)} />
        <Row label="Order size: 1st, 2nd, later" value={`${ksh(m.avg_first_order_minor)} · ${ksh(m.avg_second_order_minor)} · ${ksh(m.avg_later_order_minor)}`} />
        <Row label="Approved but no order yet" value={String(m.approved_no_order)} />
        <Row label="Blocked (late, maintenance or written off)" value={String(m.blocked)} />
        <Row label="Stopped ordering (60+ days quiet)" value={String(m.quiet_60_days)} />
      </Card>

      {r.money && (() => {
        const mo = r.money;
        const income = Object.values(mo.income).reduce((a, b) => a + Number(b), 0);
        const costs = Object.values(mo.costs).reduce((a, b) => a + Number(b), 0);
        return (
          <>
            <Heading>Money</Heading>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              <Stat dark icon="trending-up" label="Income less costs" value={ksh(income - costs)} note={`${ksh(income)} in, ${ksh(costs)} out`} />
              <Stat dark icon="business" label="KCB (per books)" value={ksh(mo.kcb_minor)} note={`${ksh(mo.receivable_minor)} owed to Pesara`} />
              <Stat icon="cash" label="Earned per order" value={ksh(mo.earn_per_order_minor)} note="Processing fee plus markup" />
              <Stat icon="person-add" label="Cost per paying member" value={ksh(mo.cost_per_paying_member_minor)} note={`Facilitation ÷ ${mo.paying_members} members who paid to join`} />
            </View>
            <Card>
              <Row label="Lent so far" value={`${ksh(mo.lent_minor)} · ${mo.orders_funded} orders`} />
              <Row label="Markup earned (from payments)" value={ksh(mo.income.markup_earned_minor)} />
              <Row label="Markup still to earn" value={ksh(mo.deferred_markup_minor)} />
              <Row label="Processing fees" value={ksh(mo.income.processing_minor)} />
              <Row label="Registration, books, maintenance" value={ksh(Number(mo.income.registration_minor) + Number(mo.income.books_minor) + Number(mo.income.maintenance_minor))} />
              <Row label="Facilitation" value={ksh(mo.costs.facilitation_minor)} />
              <Row label="M-Pesa and bank charges" value={ksh(mo.costs.charges_minor)} />
              <Row label="SMS" value={ksh(mo.costs.sms_minor)} />
              <Row label="Pesara owes staff (paid personally)" value={ksh(mo.owed_to_staff_minor)} strong />
            </Card>
            {mo.weekly.length > 0 && (
              <Card>
                <Text style={{ fontWeight: '700', color: colors.ink }}>Lent and collected, week by week</Text>
                {mo.weekly.map((w) => <Row key={w.week} label={`Week of ${formatDate(w.week)}`} value={`out ${ksh(w.lent_minor)} · in ${ksh(w.collected_minor)}`} />)}
              </Card>
            )}
          </>
        );
      })()}

      <Heading action="Manage" onAction={() => router.push('/officer/groups')}>Groups</Heading>
      {r.groups.length === 0 && <Body muted>No groups yet. Add them under Field officer → Groups and chamas.</Body>}
      {r.groups.map((g) => (
        <Card key={g.id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontWeight: '800', color: colors.ink, flex: 1 }}>{g.name}</Text>
            {g.late_members > 0 && <Pill label={`${g.late_members} late`} tone="bad" />}
          </View>
          <Body muted>{[g.area, g.officer_phone ? `Officer ${who(g.officer_name, g.officer_phone)}` : null].filter(Boolean).join(' · ')}</Body>
          <Row label="Members" value={`${g.members} · ${g.on_app} on the app`} />
          <Row label="Orders · still owed" value={`${g.orders} · ${ksh(g.outstanding_minor)}`} />
          {Number(g.overdue_minor) > 0 && <Row label="Overdue" value={ksh(g.overdue_minor)} />}
        </Card>
      ))}
      {r.areas.length > 0 && (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.ink }}>By area</Text>
          {r.areas.map((a) => (
            <Row key={a.area} label={a.area} value={`${a.members} members · ${a.orders} orders · ${ksh(a.outstanding_minor)} owed${Number(a.overdue_minor) ? ` · ${ksh(a.overdue_minor)} late` : ''}`} />
          ))}
        </Card>
      )}

      <Heading action="Complaints" onAction={() => router.push('/officer/complaints')}>Compliance</Heading>
      <Card>
        <Row label="Orders with proof of the stock sale" value={`${r.compliance.orders_funded - r.compliance.orders_without_receipt} of ${r.compliance.orders_funded}`} />
        <Row label="Complaints open · resolved" value={`${r.compliance.complaints_open} · ${r.compliance.complaints_resolved}`} />
        <Row label="Average time to resolve" value={days(r.compliance.avg_days_to_resolve)} />
        <Row label="Members who accepted the terms and data consent" value={`${r.compliance.members_consented} of ${r.compliance.members}`} />
      </Card>
      {r.compliance.missing_receipts.length > 0 && (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.ink }}>Orders still missing a receipt</Text>
          {r.compliance.missing_receipts.map((x) => (
            <Pressable key={x.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/admin/stock/[id]', params: { id: x.id } })}>
              <Row label={`${x.name ?? 'Member'} · ${x.ref}`} value={`${ksh(x.cost_minor)} ›`} />
            </Pressable>
          ))}
        </Card>
      )}
      <Body muted>{`Figures as of ${formatDate(r.as_of)}. Payments count once confirmed. "On time" means fully paid by its due date.`}</Body>
    </>
  );
}
