// Profile → My work: an employee's contract to sign, payslips and this month's targets.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ContractPaper, ContractSign, type Contract } from '@/components/contract-view';
import { Body, Button, Card, Empty, ErrorText, Field, Heading, ListItem, Loading, Pill, Row, ScrollScreen, Segmented } from '@/components/ui';
import { DownloadButton } from '@/components/download-button';
import { confirmAction } from '@/lib/confirm';
import { downloadPayslip } from '@/lib/pdf';
import { friendlyError } from '@/lib/errors';
import { useAuth } from '@/lib/auth';
import { useLang } from '@/lib/i18n';
import { formatDate, formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { shortKsh, TopStats, TopTitle, TopSkeleton } from '@/components/top';

type Emp = { id: string; full_name: string; job_title: string; start_date: string; annual_leave_days: number; phone: string };
type EmpContract = { id: string; status: 'pending' | 'signed' | 'void'; body: string; body_sha256: string; signed_name: string | null; signed_at: string | null; signature_sha256: string | null };
type Slip = { id: string; period: string; gross_minor: number; nssf_minor: number; shif_minor: number; ahl_minor: number; paye_minor: number;
  deductions: { label: string; amount_minor: number }[]; net_minor: number; days_worked: number; days_in_month: number; unpaid_leave_days: number; pay_basis: string };
type Leave = { id: string; kind: string; start_date: string; end_date: string; days: number; status: string; decision_note: string | null };
type Balance = { accrued: number; used: number; pending: number; left: number; sick_used: number; entitled: number };
type Score = { registrations: number; collected_minor: number; on_time_pct: number | null; target_registrations: number | null; target_collected_minor: number | null; target_on_time_pct: number | null };

export default function MyWork() {
  const { session } = useAuth();
  const { t, locale } = useLang();
  const [emp, setEmp] = useState<Emp | null | undefined>(undefined);
  const [contract, setContract] = useState<EmpContract | null>(null);
  const [slips, setSlips] = useState<Slip[]>([]);
  const [slipPaid, setSlipPaid] = useState<Record<string, number>>({});
  const [score, setScore] = useState<Score | null>(null);
  const [leave, setLeave] = useState<Leave[]>([]);
  const [bal, setBal] = useState<Balance | null>(null);
  const [form, setForm] = useState<{ kind: string; from: string; to: string; reason: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!session) return;
    const { data: e } = await supabase.from('employees').select('id, full_name, job_title, start_date, annual_leave_days, phone').eq('profile_id', session.user.id).maybeSingle();
    setEmp((e as Emp | null) ?? null);
    if (!e) return;
    const d = new Date();
    const period = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
    const [{ data: c }, { data: s }, { data: sc }, { data: lv }, { data: b }] = await Promise.all([
      supabase.from('employment_contracts').select('id, status, body, body_sha256, signed_name, signed_at, signature_sha256').neq('status', 'void').maybeSingle(),
      supabase.from('payslips').select('*').order('period', { ascending: false }).limit(12),
      supabase.rpc('staff_scorecard', { p_period: period }),
      supabase.from('leave_requests').select('id, kind, start_date, end_date, days, status, decision_note').neq('status', 'cancelled').order('start_date', { ascending: false }).limit(20),
      supabase.rpc('leave_balance'),
    ]);
    setLeave((lv as Leave[]) ?? []);
    setBal((b as Balance) ?? null);
    setContract(c as EmpContract | null);
    setSlips((s as Slip[]) ?? []);
    const { data: pp } = await supabase.from('payslip_payments').select('payslip_id, amount_minor');
    const m: Record<string, number> = {};
    for (const x of (pp as { payslip_id: string; amount_minor: number }[] | null) ?? []) m[x.payslip_id] = (m[x.payslip_id] ?? 0) + Number(x.amount_minor);
    setSlipPaid(m);
    setScore(((sc as Score[]) ?? [])[0] ?? null);
  }, [session]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const month = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString(locale, { month: 'long', year: 'numeric' });

  if (emp === undefined) return <ScrollScreen title={t('My work')} top={<TopSkeleton />}><Loading /></ScrollScreen>;
  if (!emp) return <ScrollScreen title={t('My work')}><Empty icon="briefcase-outline" title={t('No staff record')} body={t('Ask Pesara to add you as staff.')} /></ScrollScreen>;

  const c: Contract | null = contract ? { kind: 'employment', status: contract.status, body: contract.body, name: emp.full_name,
    phone_hint: `07••••${emp.phone.slice(-3)}`, signed_at: contract.signed_at, signed_name: contract.signed_name,
    body_sha256: contract.body_sha256, signature_sha256: contract.signature_sha256 } : null;

  return (
    <ScrollScreen title={t('My work')} onRefresh={load} top={<View style={{ gap: 14 }}>
      <TopTitle icon="briefcase-outline" title={emp.full_name}
        sub={`${emp.job_title} · ${t('since {date}', { date: formatDate(emp.start_date) })}`} />
      <TopStats items={score ? [
        { label: score.target_registrations ? t('Registered, of {n}', { n: score.target_registrations }) : t('Members registered'), value: String(score.registrations),
          pct: score.target_registrations ? (100 * score.registrations) / score.target_registrations : undefined },
        { label: score.target_collected_minor ? t('Collected, of {n}', { n: formatKsh(score.target_collected_minor) }) : t('Collected'), value: shortKsh(score.collected_minor),
          pct: score.target_collected_minor ? (100 * score.collected_minor) / score.target_collected_minor : undefined },
        { label: t('Paid on time'), value: score.on_time_pct == null ? '–' : `${score.on_time_pct}%`, lime: true,
          pct: score.target_on_time_pct && score.on_time_pct != null ? (100 * score.on_time_pct) / score.target_on_time_pct : undefined },
      ] : [
        { label: t('Leave left'), value: bal ? t('{n} days', { n: bal.left }) : '–', lime: true },
        { label: t('Leave a year'), value: t('{n} days', { n: emp.annual_leave_days }) },
      ]} />
    </View>}>

      {c && (
        <>
          <Heading>{t('Employment contract')}</Heading>
          {c.status !== 'signed' && <ContractPaper body={c.body} />}
          <ContractSign contract={c}
            send={async () => (await supabase.rpc('send_employment_code', { p_contract: contract!.id }))}
            sign={async (name, code) => (await supabase.rpc('sign_employment_contract', { p_contract: contract!.id, p_name: name, p_code: code }))}
            onSigned={load} />
        </>
      )}

      <Heading>{t('Leave')}</Heading>
      <Card>
        {bal && <Row label={t('Annual leave left')} value={t('{a} of {b} days earned so far', { a: bal.left, b: bal.accrued })} strong />}
        {bal && bal.pending > 0 && <Body muted>{t('{n} days waiting for approval', { n: bal.pending })}</Body>}
        {!form ? <Button label={t('Ask for leave')} variant="ghost" icon="calendar-outline" onPress={() => setForm({ kind: 'annual', from: '', to: '', reason: '' })} /> : (
          <>
            <Segmented label={t('Type')} value={form.kind} onChange={(v) => setForm({ ...form, kind: v })} options={[
              { value: 'annual', label: t('Annual') }, { value: 'sick', label: t('Sick') }, { value: 'compassionate', label: t('Compassionate') },
              { value: 'maternity', label: t('Maternity') }, { value: 'paternity', label: t('Paternity') }, { value: 'unpaid', label: t('Unpaid') }]} />
            <Field label={t('First day (YYYY-MM-DD)')} value={form.from} onChangeText={(v) => setForm({ ...form, from: v })} placeholder="2026-12-14" />
            <Field label={t('Last day (YYYY-MM-DD)')} value={form.to} onChangeText={(v) => setForm({ ...form, to: v })} placeholder="2026-12-16" />
            <Field label={t('Reason (optional)')} value={form.reason} onChangeText={(v) => setForm({ ...form, reason: v })} />
            <Body muted>{t('Sundays are not counted. Unpaid leave is taken off that month’s pay.')}</Body>
            <Button label={t('Send request')} variant="accent" loading={busy} onPress={async () => {
              setError(null);
              if (!/^\d{4}-\d{2}-\d{2}$/.test(form.from) || !/^\d{4}-\d{2}-\d{2}$/.test(form.to)) return setError(t('Dates as YYYY-MM-DD.'));
              setBusy(true);
              const { error: e } = await supabase.rpc('request_leave', { p_kind: form.kind, p_start: form.from, p_end: form.to, p_reason: form.reason });
              setBusy(false);
              if (e) return setError(friendlyError(e));
              setForm(null); load();
            }} />
            <Button label={t('Cancel')} variant="ghost" onPress={() => setForm(null)} />
          </>
        )}
        {error && <ErrorText>{error}</ErrorText>}
      </Card>
      {leave.map((l) => (
        <Card key={l.id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontWeight: '700', color: colors.ink, flex: 1 }}>{`${formatDate(l.start_date)} – ${formatDate(l.end_date)} · ${t('{n} days', { n: l.days })}`}</Text>
            <Pill label={l.status === 'approved' ? t('Approved') : l.status === 'pending' ? t('Waiting') : t('Not approved')}
              tone={l.status === 'approved' ? 'good' : l.status === 'pending' ? 'warn' : undefined} />
          </View>
          {l.decision_note && <Body muted>{l.decision_note}</Body>}
          {(l.status === 'pending' || (l.status === 'approved' && l.start_date > new Date().toISOString().slice(0, 10))) && (
            <Pressable onPress={() => confirmAction(t('Withdraw this leave?'), '', t('Withdraw'), async () => {
              const { error: e } = await supabase.rpc('cancel_leave', { p_id: l.id });
              if (e) setError(friendlyError(e)); else load();
            })}><Text style={{ color: colors.green, fontWeight: '700' }}>{t('Withdraw')}</Text></Pressable>
          )}
        </Card>
      ))}

      <Card>
        <ListItem icon="document-text-outline" title={t('My staff details')} subtitle={t('ID, KRA, NSSF, SHA, pay and next of kin')} onPress={() => router.push('/staff-details')} />
        <ListItem icon="book-outline" title={t('Staff guides')} subtitle={t('How we work, as a stamped PDF')} onPress={() => router.push('/guides')} />
      </Card>
      <Heading>{t('Payslips')}</Heading>
      {slips.length === 0 && <Body muted>{t('Payslips show here each month.')}</Body>}
      {slips.map((s) => (
        <Card key={s.id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '800', color: colors.ink }}>{month(s.period)}</Text>
            <Text style={{ fontWeight: '800', color: colors.green }}>{formatKsh(s.net_minor)}</Text>
          </View>
          {s.days_worked < s.days_in_month && <Body muted>{t('{a} of {b} days', { a: s.days_worked, b: s.days_in_month })}{s.unpaid_leave_days ? ` · ${t('{n} days unpaid leave', { n: s.unpaid_leave_days })}` : ''}</Body>}
          <Row label={t('Gross pay')} value={formatKsh(s.gross_minor)} />
          <Row label="NSSF" value={`− ${formatKsh(s.nssf_minor)}`} />
          <Row label="SHIF" value={`− ${formatKsh(s.shif_minor)}`} />
          <Row label={t('Housing levy')} value={`− ${formatKsh(s.ahl_minor)}`} />
          <Row label="PAYE" value={`− ${formatKsh(s.paye_minor)}`} />
          {s.deductions.map((d, i) => <Row key={i} label={d.label} value={`− ${formatKsh(d.amount_minor)}`} />)}
          <Row label={t('Take-home')} value={formatKsh(s.net_minor)} strong />
          {!!slipPaid[s.id] && slipPaid[s.id] < s.net_minor && <Row label={t('Paid so far')} value={formatKsh(slipPaid[s.id])} />}
          <DownloadButton label={t('Download payslip (PDF)')} run={() => downloadPayslip(s.id)} />
        </Card>
      ))}
    </ScrollScreen>
  );
}
