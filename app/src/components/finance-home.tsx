// Admin → Today, for finance: what needs you, today's money, repayments, matching the bank, and reports.
// Order follows the working day: act first, then check the money, then chase, then reconcile.
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, Text, TextInput, View } from 'react-native';

import { DayReportPanel } from '@/components/day-report';
import { H, Hero, Money, SoftCard, TaskRow, shillings } from '@/components/premium';
import { DownloadButton } from '@/components/download-button';
import { KycGaps } from '@/components/kyc-gaps';
import { NewClients } from '@/components/new-clients';
import { ScorecardPanel } from '@/components/scorecard';
import { Body, Button, Card, ErrorText, Heading, Pill } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { formatKsh } from '@/lib/money';
import { downloadBusinessReport, downloadDayReport, downloadMonthlyReport } from '@/lib/pdf';
import { formatKenyanPhone } from '@/lib/phone';
import { parseReceipts } from '@/lib/sms-receipts';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Counts = { orders: number; members: number; claims: number; remits: number; withdrawals: number };
type Dest = 'stock' | 'members' | 'payments' | 'investors' | 'staff';

export function FinanceHome({ counts, onOpen }: { counts: Counts; onOpen: (t: Dest) => void }) {
  return (
    <>
      <FinanceToday counts={counts} onOpen={onOpen} />
      <ScorecardPanel />
      <BankMatch />
      <NewClients finance />
      <KycGaps showOfficer />
      <DayReportPanel />
      <RepaymentsBoard />
      <Reports onOpen={onOpen} />
    </>
  );
}

type Today = { in_minor: number | null; out_minor: number | null; owed_to_staff_minor: number | null; late_minor: number; late_clients: number; book_minor: number;
  approve: number; approve_minor: number; payout: number; payout_minor: number; claims: number; remits: number; withdrawals: number; withdrawals_minor: number; members: number };

/** Money in and out today, then everything waiting on finance, each with the one button that does it. */
function FinanceToday({ counts, onOpen }: { counts: Counts; onOpen: (t: Dest) => void }) {
  const [d, setD] = useState<Today | null>(null);
  useFocusEffect(useCallback(() => { supabase.rpc('finance_today').then(({ data }) => setD((data as Today) ?? null)); }, []));
  useEffect(() => { /* refresh when the counts above change */ supabase.rpc('finance_today').then(({ data }) => setD((data as Today) ?? null)); }, [counts.claims, counts.remits, counts.withdrawals, counts.orders, counts.members]);
  if (!d) return null;
  const small = (label: string, v: string, gold?: boolean) => (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ fontSize: 11.5, color: H.soft }}>{label}</Text>
      <Text style={{ fontFamily: 'BricolageGrotesque_700Bold', fontSize: 16, color: gold ? H.gold : H.cream, fontVariant: ['tabular-nums'] }}>{v}</Text>
    </View>
  );
  type R = Parameters<typeof TaskRow>[0];
  const rows: R[] = [];
  if (d.approve > 0) rows.push({ icon: 'clipboard-outline', title: 'Approve new clients', sub: `KSh ${shillings(d.approve_minor)} of stock`, count: d.approve, action: 'Review', onPress: () => onOpen('stock') });
  if (d.payout > 0) rows.push({ icon: 'paper-plane-outline', tone: 'gold', title: 'Pay out orders', sub: `Accepted · KSh ${shillings(d.payout_minor)}`, count: d.payout, action: 'Pay out', onPress: () => onOpen('stock') });
  if (d.claims + d.remits > 0) rows.push({ icon: 'checkmark-done-outline', tone: 'good', title: 'Confirm payments', sub: `${d.claims} from members · ${d.remits} officer collections`, count: d.claims + d.remits, action: 'Match', onPress: () => onOpen('payments') });
  if (d.withdrawals > 0) rows.push({ icon: 'wallet-outline', tone: 'grey', title: 'Savings withdrawals', sub: `KSh ${shillings(d.withdrawals_minor)} to M-Pesa`, count: d.withdrawals, action: 'Check', onPress: () => onOpen('payments') });
  if (d.members > 0) rows.push({ icon: 'person-add-outline', tone: 'grey', title: 'New members to review', count: d.members, action: 'Review', onPress: () => onOpen('members') });
  return (
    <>
      <Hero>
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 13, color: H.soft }}>Came in today</Text>
          <Money minor={d.in_minor ?? 0} size={36} />
        </View>
        <View style={{ flexDirection: 'row', gap: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(201,174,128,0.35)' }}>
          {small('Went out (KCB)', shillings(d.out_minor ?? 0))}
          {small('Late', shillings(d.late_minor), d.late_minor > 0)}
          {small('Owed to you', shillings(d.owed_to_staff_minor ?? 0))}
        </View>
      </Hero>
      <Heading>{rows.length ? `Needs you · ${rows.length}` : 'Needs you'}</Heading>
      <SoftCard>
        {rows.length === 0
          ? <View style={{ paddingVertical: 16 }}><Body muted>Nothing waiting. New clients and matching are below.</Body></View>
          : rows.map((r, i) => <TaskRow key={r.title} {...r} last={i === rows.length - 1} />)}
      </SoftCard>
    </>
  );
}

function NeedsYou({ counts, onOpen }: { counts: Counts; onOpen: (t: Dest) => void }) {
  const all: { n: number; label: string; to: Dest }[] = [
    { n: counts.orders, label: 'Other stock orders waiting for a decision', to: 'stock' },
    { n: counts.remits, label: 'Officer collections to confirm', to: 'payments' },
    { n: counts.claims, label: 'Payments members reported, to check', to: 'payments' },
    { n: counts.withdrawals, label: 'Savings withdrawals to pay', to: 'payments' },
    { n: counts.members, label: 'New members to review', to: 'members' },
  ];
  const rows = all.filter((r) => r.n > 0);
  return (
    <>
      <Heading>Needs you</Heading>
      <Card>
        {rows.length === 0 && <Body muted>Nothing waiting outside the new clients below.</Body>}
        {rows.map((r) => (
          <Pressable key={r.label} accessibilityRole="button" onPress={() => onOpen(r.to)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}>
            <View style={{ minWidth: 30, height: 30, borderRadius: 15, backgroundColor: colors.yellowSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}>
              <Text style={{ fontWeight: '800', color: colors.warnText }}>{r.n}</Text>
            </View>
            <Text style={{ flex: 1, color: colors.ink, fontWeight: '600' }}>{r.label}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Pressable>
        ))}
      </Card>
    </>
  );
}

type Due = { ref: string; name: string | null; phone: string; officer: string | null; officer_phone: string | null; amount_minor: number };
type Late = Omit<Due, 'amount_minor'> & { overdue_minor: number; days_late: number; owed_minor: number };
type Board = { today: string; due_today: Due[]; due_tomorrow: Due[]; late: Late[] };

function RepaymentsBoard() {
  const [b, setB] = useState<Board | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useFocusEffect(useCallback(() => {
    supabase.rpc('finance_repayments').then(({ data, error }) => { if (error) setErr(friendlyError(error)); else { setErr(null); setB(data as Board); } });
  }, []));
  if (err) return <ErrorText>{err}</ErrorText>;
  if (!b) return null;
  const total = (xs: { amount_minor?: number; overdue_minor?: number }[]) => xs.reduce((a, x) => a + Number(x.amount_minor ?? x.overdue_minor ?? 0), 0);
  const call = (p: string | null) => p && Linking.openURL(`tel:+${p}`);
  const line = (x: Due | Late, amount: number, note?: string) => (
    <View key={x.ref} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.ink, fontWeight: '700' }}>{x.name ?? formatKenyanPhone(x.phone)}</Text>
        <Text style={{ color: colors.muted, fontSize: 12 }}>{[x.ref, note, x.officer ? `Officer ${x.officer}` : null].filter(Boolean).join(' · ')}</Text>
      </View>
      <Text style={{ color: colors.ink, fontWeight: '700' }}>{formatKsh(amount)}</Text>
      {x.officer_phone && (
        <Pressable accessibilityRole="button" accessibilityLabel={`Call ${x.officer}`} hitSlop={8} onPress={() => call(x.officer_phone)}>
          <Ionicons name="call-outline" size={20} color={colors.green} />
        </Pressable>
      )}
    </View>
  );
  return (
    <>
      <Heading>Repayments</Heading>
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontWeight: '700', color: colors.ink }}>Late</Text>
          {b.late.length > 0 ? <Pill label={`${b.late.length} · ${formatKsh(total(b.late))}`} tone="bad" /> : <Pill label="Nobody late" tone="good" />}
        </View>
        {b.late.map((x) => line(x, x.overdue_minor, `${x.days_late} day${x.days_late === 1 ? '' : 's'} late`))}
      </Card>
      <Card>
        <Text style={{ fontWeight: '700', color: colors.ink }}>{`Due today · ${formatKsh(total(b.due_today))}`}</Text>
        {b.due_today.length === 0 && <Body muted>Nothing due today.</Body>}
        {b.due_today.map((x) => line(x, x.amount_minor))}
      </Card>
      <Card>
        <Text style={{ fontWeight: '700', color: colors.ink }}>{`Due tomorrow · ${formatKsh(total(b.due_tomorrow))}`}</Text>
        {b.due_tomorrow.length === 0 && <Body muted>Nothing due tomorrow.</Body>}
        {b.due_tomorrow.map((x) => line(x, x.amount_minor))}
      </Card>
    </>
  );
}

type Match = { mpesa_ref: string; found: boolean; where: string | null };

function BankMatch() {
  const [text, setText] = useState('');
  const [rows, setRows] = useState<(Match & { amount_minor: number })[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function check() {
    setErr(null);
    const rs = parseReceipts(text);
    if (rs.length === 0) return setErr('Paste the KCB or M-Pesa messages, one or many. Each needs its M-Pesa code and amount.');
    setBusy(true);
    const { data, error } = await supabase.rpc('match_receipts', { p_refs: rs.map((r) => r.mpesa_ref) });
    setBusy(false);
    if (error) return setErr(friendlyError(error));
    const amount = new Map(rs.map((r) => [r.mpesa_ref, r.amount_minor]));
    setRows((data as Match[]).map((m) => ({ ...m, amount_minor: amount.get(m.mpesa_ref) ?? 0 })));
  }
  const missing = rows?.filter((r) => !r.found) ?? [];
  return (
    <>
      <Heading>Match the bank</Heading>
      <Card>
        <Body muted>Paste the day&apos;s KCB and M-Pesa messages. Any payment that is not in Pesara&apos;s records is shown in red.</Body>
        <TextInput value={text} onChangeText={setText} multiline placeholder="Ksh 2500.00 received in a/c PESARA LIMITED … M-PESA Ref UL10248ROQ"
          placeholderTextColor={colors.muted}
          style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 12, minHeight: 90, color: colors.ink, textAlignVertical: 'top' }} />
        <Button label="Check against the books" icon="git-compare-outline" loading={busy} onPress={check} />
        {err && <ErrorText>{err}</ErrorText>}
        {rows && (
          <>
            <Text style={{ fontWeight: '700', color: missing.length ? colors.danger : colors.good }}>
              {missing.length ? `${missing.length} of ${rows.length} not in the books · ${formatKsh(missing.reduce((a, r) => a + r.amount_minor, 0))}` : `All ${rows.length} are in the books`}
            </Text>
            {rows.map((r) => (
              <View key={r.mpesa_ref} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingVertical: 4 }}>
                <Text style={{ color: r.found ? colors.ink : colors.danger, fontWeight: r.found ? '400' : '700', flex: 1 }}>{`${r.mpesa_ref} · ${r.found ? r.where : 'not recorded'}`}</Text>
                <Text style={{ color: r.found ? colors.ink : colors.danger }}>{formatKsh(r.amount_minor)}</Text>
              </View>
            ))}
          </>
        )}
      </Card>
    </>
  );
}

function Reports({ onOpen }: { onOpen: (t: Dest) => void }) {
  return (
    <>
      <Heading>Reports</Heading>
      <Card>
        <DownloadButton label="Today's report (PDF)" run={() => downloadDayReport(null)} />
        <DownloadButton label="Month by month (PDF)" run={() => downloadMonthlyReport(6)} />
        <DownloadButton label="Business report (PDF)" run={() => downloadBusinessReport()} />
        <Button label="Investor statements" variant="ghost" icon="pie-chart-outline" onPress={() => onOpen('investors')} />
        <Button label="Payroll and payslips" variant="ghost" icon="people-outline" onPress={() => onOpen('staff')} />
      </Card>
    </>
  );
}
