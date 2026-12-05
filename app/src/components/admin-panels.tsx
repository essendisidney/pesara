// Admin-only panels: business totals, field officers and website enquiries.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';

import { Body, Button, Card, Empty, Field, Heading, Loading, Mark, Pill, Row, Segmented, Table, type IconName } from '@/components/ui';
import { formatDate, formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { downloadReport } from '@/lib/export';
import { supabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';
import { BRASS, BRASS_SOFT, Figure } from '@/components/lux';
import { H } from '@/components/premium';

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


export function Stat({ label, value, note, icon, dark }: { label: string; value: string; note?: string; icon?: IconName; dark?: boolean }) {
  // Quiet cards with a hairline edge; "dark" is the emerald card with a brass edge for the lead figures.
  return (
    <View style={{ flexBasis: '46%', flexGrow: 1, backgroundColor: dark ? H.bg : colors.card, borderRadius: 20, padding: 16, gap: 6,
      borderWidth: 1, borderColor: dark ? BRASS : colors.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {icon && <Ionicons name={icon} size={15} color={dark ? '#C8F169' : colors.brass} />}
        <Text style={{ flex: 1, fontSize: 12, color: dark ? H.soft : colors.muted, fontWeight: '600', letterSpacing: 0.2 }} numberOfLines={2}>{label}</Text>
      </View>
      <Figure value={value} size={30} color={dark ? H.cream : colors.ink} />
      {note ? <Text style={{ fontSize: 12, color: dark ? H.soft : colors.muted }}>{note}</Text> : null}
    </View>
  );
}

/** The top of Admin: the date, who is signed in, and one tap to each queue. */
export function AdminHero({ name, role, counts, onOpen }: {
  name: string; role: string;
  counts: { key: string; label: string; value: number; icon: IconName }[];
  onOpen: (key: string) => void;
}) {
  const now = new Date();
  const h = now.getHours();
  const greet = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const date = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <LinearGradient colors={['#0F4038', '#0A322E', '#061F1C']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={{ borderRadius: 26, padding: 20, gap: 18, overflow: 'hidden', borderWidth: 1, borderColor: BRASS }}>
      <View pointerEvents="none" style={{ position: 'absolute', right: -70, top: -70, width: 190, height: 190, borderRadius: 95, borderWidth: 1, borderColor: 'rgba(200,241,105,0.38)' }} />
      <View pointerEvents="none" style={{ position: 'absolute', right: -40, top: -40, width: 130, height: 130, borderRadius: 65, borderWidth: 1, borderColor: 'rgba(200,241,105,0.22)' }} />
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: H.soft, fontSize: 12.5, letterSpacing: 0.3 }}>{date}</Text>
          <Text style={{ color: H.cream, fontSize: 23, fontFamily: fonts.figure, letterSpacing: -0.2 }} numberOfLines={2}>{`${greet}, ${name.split(' ')[0]}`}</Text>
        </View>
        <View style={{ borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5, borderWidth: 1, borderColor: BRASS }}>
          <Text style={{ color: '#C8F169', fontWeight: '700', fontSize: 11.5, letterSpacing: 0.6 }}>{role}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: BRASS_SOFT, paddingTop: 14 }}>
        {counts.map((c, i) => (
          <Pressable key={c.key} onPress={() => onOpen(c.key)} accessibilityRole="button" accessibilityLabel={`${c.label}: ${c.value}`}
            style={({ pressed }) => [{ flex: 1, gap: 2, paddingLeft: i ? 14 : 0, borderLeftWidth: i ? 1 : 0, borderLeftColor: BRASS_SOFT }, pressed && { opacity: 0.7 }]}>
            <Text style={{ color: c.value > 0 ? H.gold : H.cream, fontSize: 30, fontFamily: fonts.figure, fontVariant: ['lining-nums', 'tabular-nums'] }}>{c.value}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              {c.value > 0 && <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: H.gold }} />}
              <Text style={{ color: H.soft, fontSize: 12, fontWeight: '600' }} numberOfLines={1}>{c.label}</Text>
            </View>
          </Pressable>
        ))}
      </View>
    </LinearGradient>
  );
}

/** Tabs as quiet text with a brass underline under the one you are on. */
export function AdminTabs<T extends string>({ tabs, value, onChange }: {
  tabs: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void;
}) {
  // Pill tabs, the same as the chips on every other page; a count shows what waits in each.
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
      {tabs.map((t) => {
        const on = t.value === value;
        return (
          <Pressable key={t.value} onPress={() => onChange(t.value)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 16, borderRadius: 999,
              backgroundColor: on ? '#0A322E' : colors.card, borderWidth: 1, borderColor: on ? '#0A322E' : colors.line, opacity: pressed ? 0.85 : 1 })}>
            <Text style={{ fontWeight: '700', fontSize: 14, color: on ? '#FFFFFF' : colors.ink }}>{t.label}</Text>
            {!!t.count && (
              <View style={{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: '#C8F169' }}>
                <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#0A322E', fontVariant: ['tabular-nums'] }}>{t.count}</Text>
              </View>
            )}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

type Team = {
  members: number; on_app: number; not_on_app: number; reg_paid: number; approved: number; open_orders: number;
  officers: number; officers_signed_up: number; no_officer: number;
  by_officer: { name: string | null; phone: string; signed_up: boolean; members: number; on_app: number; reg_paid: number; approved: number; open_orders: number }[];
};

/** Downloads the whole company report as one Excel workbook. */
export function DownloadReport() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function go() {
    setBusy(true); setMsg(null);
    try { setMsg(`Saved ${await downloadReport()}`); } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <View style={{ gap: 6 }}>
      <Button label="Download Excel report" variant="ghost" icon="download-outline" onPress={go} loading={busy} />
      {msg && <Body muted>{msg}</Body>}
    </View>
  );
}

/** The whole team at a glance: members, field officers, and each officer's members. */
export function TeamPanel() {
  const [t, setT] = useState<Team | null>(null);
  useFocusEffect(useCallback(() => {
    supabase.rpc('team_summary').then(({ data }) => setT((data as Team) ?? null));
  }, []));
  if (!t) return null;
  return (
    <>
      <Heading>Team at a glance</Heading>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Stat icon="people" label="Members" value={String(t.members)} note={`${t.on_app} on the app · ${t.not_on_app} not yet`} />
        <Stat icon="walk" label="Field officers" value={String(t.officers)} note={`${t.officers_signed_up} signed in to the app`} />
        <Stat icon="checkmark-circle" label="Paid registration" value={String(t.reg_paid)} note={`${t.approved} approved on the app`} />
        <Stat icon="cube" label="Repaying an order" value={String(t.open_orders)} />
      </View>
      <Card>
        <Table columns={[{ label: 'Officer' }, { label: 'Members', width: 60 }, { label: 'On app', width: 52 }, { label: 'Paid', width: 40 }, { label: 'Orders', width: 50 }]}
          rows={t.by_officer.map((o) => ({ key: o.phone, cells: [o.name ?? formatKenyanPhone(o.phone), o.members, o.on_app, o.reg_paid, o.open_orders],
            sub: o.signed_up ? undefined : 'Not signed in yet' }))}
          total={['Total', t.by_officer.reduce((a, o) => a + o.members, 0), t.by_officer.reduce((a, o) => a + o.on_app, 0),
            t.by_officer.reduce((a, o) => a + o.reg_paid, 0), t.by_officer.reduce((a, o) => a + o.open_orders, 0)]} />
        {t.no_officer > 0 && <Body muted>{`${t.no_officer} member${t.no_officer === 1 ? '' : 's'} with no field officer (registered from the office).`}</Body>}
      </Card>
    </>
  );
}

export function OverviewPanel({ finance = true }: { finance?: boolean }) {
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
      {finance && (<>
      <Heading>Money</Heading>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Stat dark icon="trending-up" label="Income so far" value={formatKsh(income)} />
        <Stat dark icon="business" label="KCB account (per books)" value={formatKsh(o.kcb_minor)} />
        <Stat icon="cube" label="Stock still to be paid back" value={formatKsh(o.stock_outstanding_minor)} note={`${o.stock_open} open orders`} />
        {Number(o.gab_minor) > 0 && <Stat icon="swap-horizontal" label="Still in the old GAB account" value={formatKsh(o.gab_minor)} note="Collected before the move to KCB" />}
        {Number(o.savings_minor) > 0 && <Stat icon="wallet" label="Members' savings held" value={formatKsh(o.savings_minor)} note="Members can withdraw to M-Pesa any time" />}
      </View>
      <Card>
        <Row label="Registration fees" value={formatKsh(o.registration_minor)} />
        <Row label="Passbooks and Group Books" value={formatKsh(o.books_minor)} />
        <Row label="Monthly maintenance fees" value={formatKsh(o.maintenance_minor ?? 0)} />
        <Row label="Processing fees" value={formatKsh(o.processing_minor)} />
        <Row label="Murabaha markup earned" value={formatKsh(o.markup_minor)} />
        <Row label="Deposits held for orders" value={formatKsh(o.deposits_held_minor)} />
      </Card>

      </>)}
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
