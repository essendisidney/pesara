// Admin-only panels: business totals, field officers and website enquiries.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Text, View } from 'react-native';

import { Body, Button, Card, Empty, Field, Heading, Loading, Pill, Row, Segmented } from '@/components/ui';
import { formatDate, formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Overview = {
  members: number; members_active: number; members_review: number; members_unfinished: number; members_this_week: number;
  by_type: Record<string, number>; officers: number;
  kcb_minor: number; gab_minor: number; maintenance_minor: number; maintenance_due_minor: number; registration_minor: number; books_minor: number; processing_minor: number; markup_minor: number;
  savings_minor: number; deposits_held_minor: number;
  registration_unpaid: number; registration_unpaid_minor: number;
  pending_collections: number; pending_collections_minor: number;
  stock_open: number; stock_outstanding_minor: number; stock_waiting: number;
  enquiries: number; enquiries_this_week: number;
};

const TYPE_LABEL: Record<string, string> = { duka: 'Duka owners', rider: 'Riders', trader: 'Traders', chama: 'Chama members', 'not set': 'Not set yet' };

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={{ flexBasis: '47%', flexGrow: 1, backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 2 }}>
      <Text style={{ fontSize: 13, color: colors.muted, fontWeight: '600' }}>{label}</Text>
      <Text style={{ fontSize: 22, fontWeight: '800', color: colors.ink }}>{value}</Text>
      {note ? <Text style={{ fontSize: 12, color: colors.muted }}>{note}</Text> : null}
    </View>
  );
}

export function OverviewPanel() {
  const [o, setO] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useFocusEffect(useCallback(() => {
    supabase.rpc('admin_overview').then(({ data, error }) => { if (error) setErr(error.message); else setO(data as Overview); });
  }, []));
  if (err) return <Body muted>{err}</Body>;
  if (!o) return <Loading />;
  const income = Number(o.registration_minor) + Number(o.books_minor) + Number(o.maintenance_minor ?? 0) + Number(o.processing_minor) + Number(o.markup_minor);
  return (
    <>
      <Heading>Members</Heading>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Stat label="Members" value={String(o.members)} note={`${o.members_this_week} this week`} />
        <Stat label="Approved" value={String(o.members_active)} note={`${o.members_review} waiting for review`} />
        <Stat label="Details not finished" value={String(o.members_unfinished)} />
        <Stat label="Field officers" value={String(o.officers)} />
      </View>
      <Card>
        {Object.entries(o.by_type).map(([t, n]) => <Row key={t} label={TYPE_LABEL[t] ?? t} value={String(n)} />)}
      </Card>

      <Heading>Money</Heading>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Stat label="KCB account (per books)" value={formatKsh(o.kcb_minor)} />
        {Number(o.gab_minor) > 0 && <Stat label="Still in the old GAB account" value={formatKsh(o.gab_minor)} note="Collected before the move to KCB" />}
        <Stat label="Old savings to refund" value={formatKsh(o.savings_minor)} note="Pesara no longer holds savings" />
        <Stat label="Income so far" value={formatKsh(income)} />
        <Stat label="Stock still to be paid back" value={formatKsh(o.stock_outstanding_minor)} note={`${o.stock_open} open orders`} />
      </View>
      <Card>
        <Row label="Registration fees" value={formatKsh(o.registration_minor)} />
        <Row label="Passbooks and Group Books" value={formatKsh(o.books_minor)} />
        <Row label="Monthly maintenance fees" value={formatKsh(o.maintenance_minor ?? 0)} />
        <Row label="Processing fees" value={formatKsh(o.processing_minor)} />
        <Row label="Murabaha markup earned" value={formatKsh(o.markup_minor)} />
        <Row label="Deposits held for orders" value={formatKsh(o.deposits_held_minor)} />
      </Card>

      <Heading>Needs attention</Heading>
      <Card>
        <Row label="Collections waiting to be checked" value={`${o.pending_collections} · ${formatKsh(o.pending_collections_minor)}`} />
        <Row label="Registrations not paid" value={`${o.registration_unpaid} · ${formatKsh(o.registration_unpaid_minor)}`} />
        <Row label="Maintenance not yet paid (members on the app)" value={formatKsh(o.maintenance_due_minor ?? 0)} />
        <Row label="Stock orders in progress" value={String(o.stock_waiting)} />
        <Row label="Website enquiries" value={`${o.enquiries} (${o.enquiries_this_week} this week)`} />
      </Card>
      <Body muted>Figures come from the books. Only confirmed payments are counted.</Body>
    </>
  );
}

type Officer = {
  officer_id: string | null; full_name: string | null; phone: string; signed_up: boolean;
  registered: number; registered_week: number; approved: number;
  unpaid_registrations: number; unpaid_minor: number;
  sent_minor: number; sent_week_minor: number; pending_minor: number; rejected: number; last_sent_at: string | null;
};

export function OfficersPanel() {
  const [rows, setRows] = useState<Officer[] | null>(null);
  useFocusEffect(useCallback(() => {
    supabase.rpc('admin_officers').then(({ data }) => setRows((data as Officer[]) ?? []));
  }, []));
  if (!rows) return <Loading />;
  if (rows.length === 0) return <Empty icon="people-outline" title="No field officers yet" body="Add one by phone number above." />;
  return (
    <>
      <Body muted>This week runs from Monday. Use it alongside the weekly facilitation.</Body>
      {rows.map((r) => (
        <Card key={r.phone}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontWeight: '800', color: colors.ink, flexShrink: 1 }}>{r.full_name ?? formatKenyanPhone(r.phone)}</Text>
            {!r.signed_up ? <Pill label="Not signed in yet" tone="warn" /> : Number(r.registered_week) > 0 ? <Pill label="Active this week" tone="good" /> : <Pill label="Quiet this week" />}
          </View>
          {r.full_name && <Body muted>{formatKenyanPhone(r.phone)}</Body>}
          {r.signed_up && (
            <>
              <Row label="Registered this week" value={String(r.registered_week)} />
              <Row label="Registered in total" value={`${r.registered} · ${r.approved} approved`} />
              <Row label="Sent to KCB this week" value={formatKsh(r.sent_week_minor)} />
              <Row label="Sent to KCB in total" value={formatKsh(r.sent_minor)} />
              {Number(r.pending_minor) > 0 && <Row label="Waiting for you to check" value={formatKsh(r.pending_minor)} />}
              {Number(r.unpaid_registrations) > 0 && (
                <Row label="Members with registration not paid" value={`${r.unpaid_registrations} · ${formatKsh(r.unpaid_minor)}`} />
              )}
              {Number(r.rejected) > 0 && <Row label="Collections rejected" value={String(r.rejected)} />}
              <Body muted>{r.last_sent_at ? `Last collection sent ${formatDate(r.last_sent_at)}` : 'No collections sent yet'}</Body>
            </>
          )}
        </Card>
      ))}
    </>
  );
}

type Enquiry = {
  id: number; full_name: string; organisation: string | null; email: string; phone: string | null;
  country: string | null; kind: string; message: string; created_at: string;
};

const KIND_LABEL: Record<string, string> = {
  supplier: 'Wholesaler or supplier', group: 'Savings group or SACCO', investor: 'Investor or funder',
  scholar: 'Shariah scholar', press: 'Journalist', other: 'Other',
};

export function EnquiriesPanel() {
  const [rows, setRows] = useState<Enquiry[] | null>(null);
  useFocusEffect(useCallback(() => {
    supabase.from('enquiries').select('*').order('created_at', { ascending: false }).limit(100)
      .then(({ data }) => setRows((data as Enquiry[]) ?? []));
  }, []));
  if (!rows) return <Loading />;
  if (rows.length === 0) return <Empty icon="mail-outline" title="No enquiries yet" body="Messages from the Contact page on pesara.ke appear here." />;
  return (
    <>
      {rows.map((e) => (
        <Card key={e.id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ fontWeight: '800', color: colors.ink, flexShrink: 1 }}>{e.full_name}{e.organisation ? ` · ${e.organisation}` : ''}</Text>
            <Text style={{ color: colors.muted }}>{formatDate(e.created_at)}</Text>
          </View>
          <Pill label={KIND_LABEL[e.kind] ?? e.kind} />
          <Body>{e.message}</Body>
          <Text style={{ color: colors.green, fontWeight: '700' }} onPress={() => Linking.openURL(`mailto:${e.email}`)}>{e.email}</Text>
          {e.phone && <Text style={{ color: colors.green, fontWeight: '700' }} onPress={() => Linking.openURL(`tel:${e.phone!.replace(/\s/g, '')}`)}>{e.phone}</Text>}
          {e.country && <Body muted>{e.country}</Body>}
        </Card>
      ))}
    </>
  );
}

type WeekRow = {
  officer_phone: string; full_name: string | null; signed_up: boolean;
  registered: number; collected_minor: number; pending_minor: number; active_days: number;
  qualifies: boolean; due_minor: number; paid_minor: number; paid_ref: string | null; week_start: string;
};
type Rule = { weekly_minor: number; min_registrations: number; min_collected_minor: number };

function isoDate(d: Date) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// Weekly facilitation sheet. Operations can see it; only finance records payments or changes the rule.
export function FacilitationPanel({ finance }: { finance: boolean }) {
  const [weeksAgo, setWeeksAgo] = useState<'0' | '1'>('0');
  const [rows, setRows] = useState<WeekRow[] | null>(null);
  const [rule, setRule] = useState<Rule | null>(null);
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [from, setFrom] = useState<Record<string, 'kcb' | 'staff'>>({});
  const [fees, setFees] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ weekly: string; regs: string; collected: string } | null>(null);

  const day = isoDate(new Date(Date.now() - Number(weeksAgo) * 7 * 86400000));
  const load = useCallback(() => {
    supabase.rpc('officer_week', { p_week_start: day }).then(({ data, error }) => {
      if (error) setErr(error.message); else setRows((data as WeekRow[]) ?? []);
    });
    supabase.from('facilitation_settings').select('weekly_minor, min_registrations, min_collected_minor').maybeSingle()
      .then(({ data }) => setRule(data as Rule | null));
  }, [day]);
  useFocusEffect(load);

  async function pay(r: WeekRow) {
    setErr(null);
    setBusy(r.officer_phone);
    const { error } = await supabase.rpc('record_facilitation', {
      p_officer_phone: r.officer_phone, p_week_start: r.week_start, p_amount_minor: r.due_minor, p_ref: refs[r.officer_phone] ?? '', p_paid_from: from[r.officer_phone] ?? 'kcb',
      p_fee_minor: Math.round(Number((fees[r.officer_phone] ?? '').replace(/[^\d.]/g, '') || 0)) * 100,
    });
    setBusy(null);
    if (error) return setErr(error.message);
    load();
  }

  async function saveRule() {
    if (!edit) return;
    setErr(null);
    const { error } = await supabase.rpc('set_facilitation_rule', {
      p_weekly_minor: Math.round(Number(edit.weekly || 0)) * 100,
      p_min_registrations: Math.round(Number(edit.regs || 0)),
      p_min_collected_minor: Math.round(Number(edit.collected || 0)) * 100,
    });
    if (error) return setErr(error.message);
    setEdit(null);
    load();
  }

  const weekLabel = rows?.[0]?.week_start ? `Week from Monday ${formatDate(rows[0].week_start)}` : '';
  const due = (rows ?? []).filter((r) => r.qualifies && !r.paid_ref).reduce((s, r) => s + Number(r.due_minor), 0);

  return (
    <>
      <Heading>Weekly facilitation</Heading>
      <Segmented<'0' | '1'> label="" value={weeksAgo} onChange={setWeeksAgo}
        options={[{ value: '0', label: 'This week' }, { value: '1', label: 'Last week' }]} />
      {rule && (
        <Body muted>{`${weekLabel}. Rule: ${formatKsh(rule.weekly_minor)} a week for officers with at least ${rule.min_registrations} registration${rule.min_registrations === 1 ? '' : 's'}`
          + `${rule.min_collected_minor > 0 ? ` and ${formatKsh(rule.min_collected_minor)} of confirmed collections` : ''}. Still to pay: ${formatKsh(due)}.`}</Body>
      )}
      {finance && !edit && rule && (
        <Text style={{ color: colors.green, fontWeight: '700' }} onPress={() => setEdit({
          weekly: String(rule.weekly_minor / 100), regs: String(rule.min_registrations), collected: String(rule.min_collected_minor / 100) })}>
          Change the rule
        </Text>
      )}
      {finance && edit && (
        <Card>
          <Field label="Weekly amount (KSh)" value={edit.weekly} onChangeText={(v) => setEdit({ ...edit, weekly: v })} keyboardType="number-pad" />
          <Field label="Minimum registrations in the week" value={edit.regs} onChangeText={(v) => setEdit({ ...edit, regs: v })} keyboardType="number-pad" />
          <Field label="Minimum confirmed collections (KSh)" value={edit.collected} onChangeText={(v) => setEdit({ ...edit, collected: v })} keyboardType="number-pad" />
          <Button label="Save rule" onPress={saveRule} />
          <Button label="Cancel" variant="ghost" onPress={() => setEdit(null)} />
        </Card>
      )}
      {err && <Body muted>{err}</Body>}
      {!rows ? <Loading /> : rows.map((r) => (
        <Card key={r.officer_phone}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontWeight: '800', color: colors.ink, flexShrink: 1 }}>{r.full_name ?? formatKenyanPhone(r.officer_phone)}</Text>
            {r.paid_ref ? <Pill label={`Paid ${formatKsh(r.paid_minor)}`} tone="good" />
              : r.qualifies ? <Pill label={`Due ${formatKsh(r.due_minor)}`} tone="warn" />
              : <Pill label="Not qualified yet" />}
          </View>
          <Row label="Registered" value={String(r.registered)} />
          <Row label="Days active" value={String(r.active_days)} />
          <Row label="Collections confirmed" value={formatKsh(r.collected_minor)} />
          {Number(r.pending_minor) > 0 && <Row label="Collections waiting" value={formatKsh(r.pending_minor)} />}
          {r.paid_ref && <Body muted>{`M-Pesa ref ${r.paid_ref}`}</Body>}
          {finance && r.qualifies && !r.paid_ref && (
            <>
              <Field label="M-Pesa code of the payment you sent" value={refs[r.officer_phone] ?? ''} autoCapitalize="characters" maxLength={12}
                onChangeText={(v) => setRefs((x) => ({ ...x, [r.officer_phone]: v }))} placeholder="e.g. UKU754JAHB" />
              <Segmented<'kcb' | 'staff'> label="Paid from" value={from[r.officer_phone] ?? 'kcb'} onChange={(v) => setFrom((x) => ({ ...x, [r.officer_phone]: v }))}
                options={[{ value: 'kcb', label: 'Pesara KCB' }, { value: 'staff', label: 'Staff member’s own M-Pesa' }]} />
              <Field label="M-Pesa charge (KSh, from the SMS)" value={fees[r.officer_phone] ?? ''} keyboardType="number-pad" placeholder="e.g. 33"
                onChangeText={(v) => setFees((x) => ({ ...x, [r.officer_phone]: v }))} />
              <Button label={`Record ${formatKsh(r.due_minor)} paid`} variant="ghost" onPress={() => pay(r)} loading={busy === r.officer_phone} />
            </>
          )}
        </Card>
      ))}
    </>
  );
}
