// Admin → Overview, top: the day at Pesara. Payouts, money in, repayments, new members, agreements,
// what is still owed and the money position. Arrows step back through earlier days; download as PDF.
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Stat } from '@/components/admin-panels';
import { DownloadButton } from '@/components/download-button';
import { Body, Card, ErrorText, Heading, Loading, Row, Table } from '@/components/ui';
import { DayReport, dayTotals, loadDayReport, shiftDay } from '@/lib/day-report';
import { friendlyError } from '@/lib/errors';
import { formatDate, formatKsh } from '@/lib/money';
import { downloadDayReport } from '@/lib/pdf';
import { colors } from '@/theme';
import { plain } from '@/lib/words';

const KIND: Record<string, string> = { upfront: 'Deposit and fee', registration: 'Registration', passbook: 'Passbook', maintenance: 'Maintenance' };
const sh = (m: number) => Math.round(Number(m) / 100).toLocaleString('en-KE');

export function DayReportPanel() {
  const [day, setDay] = useState<string | null>(null);
  const [r, setR] = useState<DayReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useFocusEffect(useCallback(() => {
    loadDayReport(day).then((d) => { setErr(null); setR(d); }).catch((e: { message?: string }) => setErr(friendlyError(e) ?? 'Could not load the day.'));
  }, [day]));

  if (err) return <ErrorText>{err}</ErrorText>;
  if (!r) return <Loading />;
  const t = dayTotals(r);
  const today = !day;

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous day" hitSlop={12} onPress={() => setDay(shiftDay(r.day, -1))}>
          <Ionicons name="chevron-back" size={22} color={colors.ink} />
        </Pressable>
        <Heading>{today ? `Today, ${formatDate(r.day)}` : formatDate(r.day)}</Heading>
        <Pressable accessibilityRole="button" accessibilityLabel="Next day" hitSlop={12} disabled={today}
          onPress={() => setDay(shiftDay(r.day, 1) >= new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' }) ? null : shiftDay(r.day, 1))}>
          <Ionicons name="chevron-forward" size={22} color={today ? colors.line : colors.ink} />
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Stat dark icon="send" label="Paid out" value={formatKsh(t.stock)} note={`${r.payouts.length} order${r.payouts.length === 1 ? '' : 's'}`} />
        <Stat dark icon="cash" label="Money in" value={formatKsh(t.fees + t.repaid)} note={`${formatKsh(t.fees)} fees · ${formatKsh(t.repaid)} repayments`} />
        <Stat icon="person-add" label="New members" value={String(r.new_members.length)} note={`${r.signed_today} agreement${r.signed_today === 1 ? '' : 's'} signed`} />
        <Stat icon="calendar" label="Due tomorrow" value={formatKsh(r.due_next_day.amount_minor)} note={r.overdue.members ? `${r.overdue.members} late · ${formatKsh(r.overdue.amount_minor)}` : 'Nobody late'} />
      </View>

      {r.payouts.length > 0 && (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.ink }}>Paid out</Text>
          <Table columns={[{ label: 'Client' }, { label: 'Stock', width: 70 }, { label: 'Price', width: 70 }]}
            rows={r.payouts.map((p) => ({ key: p.ref, sub: `${p.at} · ${p.officer ?? '—'} · ${p.payout_ref ?? ''}${p.signed ? '' : ' · not signed'}`, cells: [p.name ?? p.ref, sh(p.stock_minor), sh(p.price_minor)] }))}
            total={['Total', sh(t.stock), sh(t.price)]} />
        </Card>
      )}
      {r.fees.length > 0 && (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.ink }}>Fees and deposits recorded</Text>
          <Table columns={[{ label: 'Client' }, { label: 'For', width: 110, align: 'left' }, { label: 'KSh', width: 70 }]}
            rows={r.fees.map((f, i) => ({ key: `${f.reference}-${i}`, sub: f.reference, cells: [f.name ?? '—', KIND[f.kind] ?? f.kind, sh(f.amount_minor)] }))}
            total={['Total', '', sh(t.fees)]} />
        </Card>
      )}
      {r.repayments.length > 0 && (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.ink }}>Weekly repayments</Text>
          <Table columns={[{ label: 'Client' }, { label: 'KSh', width: 80 }]}
            rows={r.repayments.map((p, i) => ({ key: `${p.reference}-${i}`, sub: `${p.ref} · ${p.reference}`, cells: [p.name ?? '—', sh(p.amount_minor)] }))}
            total={['Total', sh(t.repaid)]} />
        </Card>
      )}
      {r.collections.length > 0 && (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.ink }}>Officer collections</Text>
          {r.collections.map((c) => <Row key={c.mpesa_ref} label={`${c.officer} · ${c.mpesa_ref}`} value={`${formatKsh(c.amount_minor)} · ${plain(c.status)}`} />)}
        </Card>
      )}

      <Card>
        <Text style={{ fontWeight: '700', color: colors.ink }}>Still to do</Text>
        <Row label="Orders waiting for approval" value={String(r.waiting_approval)} />
        <Row label="Paid out, agreement not signed" value={String(r.unsigned_paid_out.length)} />
        {r.unsigned_paid_out.length > 0 && <Body muted>{r.unsigned_paid_out.map((u) => u.name).join(', ')}</Body>}
        <Row label="Registration owed" value={r.registration_owed.length ? `${r.registration_owed.length} · ${formatKsh(r.registration_owed.reduce((a, x) => a + Number(x.amount_minor), 0))}` : 'None'} />
        {r.registration_owed.length > 0 && <Body muted>{r.registration_owed.map((u) => u.name).join(', ')}</Body>}
      </Card>
      <Card>
        <Text style={{ fontWeight: '700', color: colors.ink }}>Money position at the end of the day</Text>
        <Row label="Members owe Pesara" value={`${formatKsh(r.position.owed_by_members_minor)} · ${r.position.open_orders} orders`} />
        <Row label="Pesara owes staff (paid personally)" value={formatKsh(r.position.owed_to_staff_minor)} strong />
        <Row label="KCB (per books)" value={formatKsh(r.position.kcb_minor)} />
        <Row label="M-Pesa and SMS charges this day" value={formatKsh(r.position.charges_today_minor)} />
      </Card>
      <DownloadButton label="Download the day report (PDF)" run={() => downloadDayReport(day)} />
    </>
  );
}
