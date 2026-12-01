// Profile → My work: an employee's contract to sign, payslips and this month's targets.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { ContractPaper, ContractSign, type Contract } from '@/components/contract-view';
import { Body, Card, Empty, Heading, Loading, Row, ScrollScreen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useLang } from '@/lib/i18n';
import { formatDate, formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Emp = { id: string; full_name: string; job_title: string; start_date: string; annual_leave_days: number; phone: string };
type EmpContract = { id: string; status: 'pending' | 'signed' | 'void'; body: string; body_sha256: string; signed_name: string | null; signed_at: string | null; signature_sha256: string | null };
type Slip = { id: string; period: string; gross_minor: number; nssf_minor: number; shif_minor: number; ahl_minor: number; paye_minor: number;
  deductions: { label: string; amount_minor: number }[]; net_minor: number; days_worked: number; days_in_month: number };
type Score = { registrations: number; collected_minor: number; on_time_pct: number | null; target_registrations: number | null; target_collected_minor: number | null; target_on_time_pct: number | null };

export default function MyWork() {
  const { session } = useAuth();
  const { t, locale } = useLang();
  const [emp, setEmp] = useState<Emp | null | undefined>(undefined);
  const [contract, setContract] = useState<EmpContract | null>(null);
  const [slips, setSlips] = useState<Slip[]>([]);
  const [score, setScore] = useState<Score | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    const { data: e } = await supabase.from('employees').select('id, full_name, job_title, start_date, annual_leave_days, phone').eq('profile_id', session.user.id).maybeSingle();
    setEmp((e as Emp | null) ?? null);
    if (!e) return;
    const d = new Date();
    const period = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
    const [{ data: c }, { data: s }, { data: sc }] = await Promise.all([
      supabase.from('employment_contracts').select('id, status, body, body_sha256, signed_name, signed_at, signature_sha256').neq('status', 'void').maybeSingle(),
      supabase.from('payslips').select('*').order('period', { ascending: false }).limit(12),
      supabase.rpc('staff_scorecard', { p_period: period }),
    ]);
    setContract(c as EmpContract | null);
    setSlips((s as Slip[]) ?? []);
    setScore(((sc as Score[]) ?? [])[0] ?? null);
  }, [session]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const month = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString(locale, { month: 'long', year: 'numeric' });

  if (emp === undefined) return <ScrollScreen title={t('My work')}><Loading /></ScrollScreen>;
  if (!emp) return <ScrollScreen title={t('My work')}><Empty icon="briefcase-outline" title={t('No staff record')} body={t('Ask Pesara to add you as staff.')} /></ScrollScreen>;

  const c: Contract | null = contract ? { kind: 'employment', status: contract.status, body: contract.body, name: emp.full_name,
    phone_hint: `07••••${emp.phone.slice(-3)}`, signed_at: contract.signed_at, signed_name: contract.signed_name,
    body_sha256: contract.body_sha256, signature_sha256: contract.signature_sha256 } : null;

  return (
    <ScrollScreen title={t('My work')} onRefresh={load}>
      <Card>
        <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 17 }}>{emp.full_name}</Text>
        <Body muted>{`${emp.job_title} · ${t('since {date}', { date: formatDate(emp.start_date) })} · ${t('{n} days leave a year', { n: emp.annual_leave_days })}`}</Body>
      </Card>

      {score && (
        <>
          <Heading>{t('This month')}</Heading>
          <Card>
            <Row label={t('Members registered')} value={score.target_registrations ? `${score.registrations} / ${score.target_registrations}` : String(score.registrations)} />
            <Row label={t('Client payments collected')} value={score.target_collected_minor ? `${formatKsh(score.collected_minor)} / ${formatKsh(score.target_collected_minor)}` : formatKsh(score.collected_minor)} />
            <Row label={t('Paid on time')} value={`${score.on_time_pct == null ? '—' : score.on_time_pct + '%'}${score.target_on_time_pct != null ? ` / ${score.target_on_time_pct}%` : ''}`} />
          </Card>
        </>
      )}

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

      <Heading>{t('Payslips')}</Heading>
      {slips.length === 0 && <Body muted>{t('Your payslips show here once Pesara approves each month’s pay.')}</Body>}
      {slips.map((s) => (
        <Card key={s.id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '800', color: colors.ink }}>{month(s.period)}</Text>
            <Text style={{ fontWeight: '800', color: colors.green }}>{formatKsh(s.net_minor)}</Text>
          </View>
          {s.days_worked < s.days_in_month && <Body muted>{t('{a} of {b} days', { a: s.days_worked, b: s.days_in_month })}</Body>}
          <Row label={t('Gross pay')} value={formatKsh(s.gross_minor)} />
          <Row label="NSSF" value={`− ${formatKsh(s.nssf_minor)}`} />
          <Row label="SHIF" value={`− ${formatKsh(s.shif_minor)}`} />
          <Row label={t('Housing levy')} value={`− ${formatKsh(s.ahl_minor)}`} />
          <Row label="PAYE" value={`− ${formatKsh(s.paye_minor)}`} />
          {s.deductions.map((d, i) => <Row key={i} label={d.label} value={`− ${formatKsh(d.amount_minor)}`} />)}
          <Row label={t('Take-home')} value={formatKsh(s.net_minor)} strong />
        </Card>
      ))}
    </ScrollScreen>
  );
}
