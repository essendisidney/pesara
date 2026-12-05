// Admin → Staff: staff files, employment contracts, monthly payroll, targets and leaving.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Stat } from '@/components/admin-panels';
import { Body, Button, Card, ErrorText, Field, Heading, Loading, Pill, Row, Segmented, Table } from '@/components/ui';
import { DownloadButton } from '@/components/download-button';
import { confirmAction } from '@/lib/confirm';
import { downloadPayrollReport, downloadPayslip } from '@/lib/pdf';
import { friendlyError } from '@/lib/errors';
import { formatAmount, formatDate, formatKsh, shillingsToMinor } from '@/lib/money';
import { formatKenyanPhone, normalizeKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { plain } from '@/lib/words';

type Employee = {
  id: string; profile_id: string | null; full_name: string; phone: string; job_title: string; employment_type: string; start_date: string;
  end_date: string | null; status: 'active' | 'exited'; national_id: string | null; kra_pin: string | null; nssf_no: string | null; sha_no: string | null;
  basic_salary_minor: number; allowance_minor: number; pay_basis: 'gross' | 'net' | 'stipend'; pay_method: 'mpesa' | 'bank'; pay_account: string | null; annual_leave_days: number;
  exit_reason: string | null; details_at: string | null; pay_changed_at: string | null; next_of_kin_name: string | null; next_of_kin_phone: string | null; date_of_birth: string | null;
};
type Contract = { id: string; employee_id: string; status: string; signed_at: string | null };
type Run = { id: string; period: string; status: 'draft' | 'approved' | 'paid'; paid_from: string | null; paid_ref: string | null; paid_at: string | null };
type Slip = {
  id: string; employee_id: string; days_worked: number; days_in_month: number; gross_minor: number; nssf_minor: number; shif_minor: number; ahl_minor: number;
  paye_minor: number; deductions: { label: string; amount_minor: number }[]; deductions_minor: number; net_minor: number; unpaid_leave_days: number; pay_basis: string;
  employer_nssf_minor: number; employer_ahl_minor: number; nita_minor: number;
};
type Score = {
  id: string; full_name: string; job_title: string; registrations: number; collected_minor: number; on_time_pct: number | null;
  target_registrations: number | null; target_collected_minor: number | null; target_on_time_pct: number | null;
};

const monthStart = (offset = 0) => {
  const d = new Date();
  const m = new Date(d.getFullYear(), d.getMonth() + offset, 1);
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-01`;
};
const monthLabel = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-KE', { month: 'long', year: 'numeric' });
const sh = (minor: number) => String(Math.round(minor / 100));
const payLabel = (e: Employee) => {
  const m = Number(e.basic_salary_minor) + Number(e.allowance_minor);
  if (!m) return 'Not set';
  return e.pay_basis === 'net' ? `${formatKsh(m)} take-home` : e.pay_basis === 'stipend' ? `${formatKsh(m)} stipend` : `${formatKsh(m)} gross`;
};
const LEAVE_KINDS = [
  { value: 'annual', label: 'Annual' }, { value: 'sick', label: 'Sick' }, { value: 'compassionate', label: 'Compassionate' },
  { value: 'maternity', label: 'Maternity' }, { value: 'paternity', label: 'Paternity' }, { value: 'unpaid', label: 'Unpaid' },
];
type Leave = { id: string; employee_id: string; kind: string; start_date: string; end_date: string; days: number; reason: string | null; status: string; decision_note: string | null };

export function StaffPanel() {
  const [staff, setStaff] = useState<Employee[] | null>(null);
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [editing, setEditing] = useState<Employee | 'new' | null>(null);
  const [section, setSection] = useState<'people' | 'payroll' | 'leave' | 'targets'>('people');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [{ data: e, error: x }, { data: c }] = await Promise.all([
      supabase.from('employees').select('*').order('status').order('full_name'),
      supabase.from('employment_contracts').select('id, employee_id, status, signed_at').neq('status', 'void'),
    ]);
    if (x) setError(friendlyError(x)); else { setStaff((e as Employee[]) ?? []); setContracts((c as Contract[]) ?? []); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!staff) return <Loading />;
  if (editing) return <EmployeeForm employee={editing === 'new' ? null : editing} contract={editing === 'new' ? null : contracts.find((c) => c.employee_id === editing.id) ?? null}
    staff={staff} onDone={() => { setEditing(null); load(); }} />;

  const active = staff.filter((s) => s.status === 'active');
  const monthly = active.reduce((a, s) => a + Number(s.basic_salary_minor) + Number(s.allowance_minor), 0);
  return (
    <>
      <Segmented label="" value={section} onChange={setSection}
        options={[{ value: 'people', label: 'People' }, { value: 'payroll', label: 'Payroll' }, { value: 'leave', label: 'Leave' }, { value: 'targets', label: 'Targets' }]} />
      {section === 'people' && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Stat dark icon="people" label="Staff" value={String(active.length)} note={`${staff.length - active.length} have left`} />
            <Stat icon="cash" label="Pay a month" value={formatKsh(monthly)} note="As set: take-home, stipend or gross" />
          </View>
          {active.some((s) => !Number(s.basic_salary_minor) && !Number(s.allowance_minor)) && (
            <Body muted>Staff with no pay set are left out.</Body>
          )}
          <Button label="Add a staff member" icon="person-add-outline" onPress={() => setEditing('new')} />
          {staff.map((s) => {
            const c = contracts.find((x) => x.employee_id === s.id);
            return (
              <Card key={s.id} onPress={() => setEditing(s)}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                  <Text style={{ fontWeight: '800', color: colors.ink, flex: 1 }}>{s.full_name}</Text>
                  {s.status === 'exited' ? <Pill label="Left" /> : !c ? <Pill label="No contract" tone="warn" />
                    : c.status === 'signed' ? <Pill label="Contract signed" tone="good" /> : <Pill label="Contract to sign" tone="warn" />}
                </View>
                <Body muted>{`${s.job_title} · ${formatKenyanPhone(s.phone)} · since ${formatDate(s.start_date)}${s.profile_id ? '' : ' · not on the app yet'}`}</Body>
                {s.status === 'active' && !s.details_at && <Pill label="Staff details not filled" tone="warn" />}
                {s.pay_changed_at && <View style={{ gap: 6 }}>
                  <Pill label={`Pay account changed ${formatDate(s.pay_changed_at)}: check before payday`} tone="warn" />
                  <Body muted>{`Now: ${s.pay_method === 'mpesa' && s.pay_account ? formatKenyanPhone(s.pay_account) : s.pay_account ?? ''}. Call ${s.full_name.split(' ')[0]} to confirm it is theirs.`}</Body>
                  <Button label="Confirmed with them" variant="ghost" icon="checkmark-circle-outline" onPress={async () => {
                    const { error: e } = await supabase.rpc('confirm_staff_pay', { p_employee: s.id }); if (e) setError(friendlyError(e)); else load(); }} />
                </View>}
                <Row label="Pay a month" value={payLabel(s)} />
              </Card>
            );
          })}
        </>
      )}
      {section === 'payroll' && <PayrollSection staff={staff} />}
      {section === 'leave' && <LeaveSection staff={staff} />}
      {section === 'targets' && <TargetsSection />}
    </>
  );
}

function EmployeeForm({ employee, contract, staff, onDone }: { employee: Employee | null; contract: Contract | null; staff: Employee[]; onDone: () => void }) {
  const [f, setF] = useState({
    full_name: employee?.full_name ?? '', phone: employee ? formatKenyanPhone(employee.phone) : '', job_title: employee?.job_title ?? 'Field officer',
    employment_type: employee?.employment_type ?? 'permanent', start_date: employee?.start_date ?? new Date().toISOString().slice(0, 10),
    national_id: employee?.national_id ?? '', kra_pin: employee?.kra_pin ?? '', nssf_no: employee?.nssf_no ?? '', sha_no: employee?.sha_no ?? '',
    pay_basis: employee?.pay_basis ?? 'net', basic: employee ? sh(employee.basic_salary_minor) : '', allowance: employee ? sh(employee.allowance_minor) : '',
    pay_method: employee?.pay_method ?? 'mpesa', pay_account: employee?.pay_account ?? '', leave: String(employee?.annual_leave_days ?? 21),
  });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const [preview, setPreview] = useState<Record<string, number> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [exitDate, setExitDate] = useState(new Date().toISOString().slice(0, 10));
  const [exitReason, setExitReason] = useState('');
  const [handover, setHandover] = useState('');

  const amount = shillingsToMinor(f.basic || '0') ?? 0;
  const allowance = shillingsToMinor(f.allowance || '0') ?? 0;
  useEffect(() => {
    if (!amount && !allowance) { setPreview(null); return; }
    let live = true;
    supabase.rpc('pay_calc', { p_basis: f.pay_basis, p_amount: amount, p_allowance: allowance }).then(({ data }) => { if (live) setPreview(data as Record<string, number>); });
    return () => { live = false; };
  }, [amount, allowance, f.pay_basis]);

  async function save() {
    setError(null); setMsg(null);
    const phone = normalizeKenyanPhone(f.phone);
    if (!phone) return setError('Enter a valid Kenyan mobile number.');
    if (f.full_name.trim().split(/\s+/).length < 2) return setError('Enter the full name.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.start_date)) return setError('Start date as YYYY-MM-DD.');
    setBusy(true);
    const { error: e } = await supabase.rpc('save_employee', { p_id: employee?.id ?? null, p: {
      full_name: f.full_name, phone, job_title: f.job_title, employment_type: f.employment_type, start_date: f.start_date,
      national_id: f.national_id, kra_pin: f.kra_pin, nssf_no: f.nssf_no, sha_no: f.sha_no,
      basic_salary_minor: shillingsToMinor(f.basic || '0') ?? 0, allowance_minor: shillingsToMinor(f.allowance || '0') ?? 0,
      pay_method: f.pay_method, pay_account: f.pay_account, annual_leave_days: Number(f.leave) || 21, pay_basis: f.pay_basis,
    } });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    onDone();
  }
  async function prepareContract() {
    if (!employee) return;
    setBusy(true); setError(null);
    const { error: e } = await supabase.rpc('prepare_employment_contract', { p_employee: employee.id });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setMsg('Contract ready. They sign it in the app under Profile → My work, with an SMS code.');
  }
  function offboard() {
    if (!employee) return;
    const h = handover.trim() ? normalizeKenyanPhone(handover) : null;
    if (handover.trim() && !h) return setError('Enter the handover officer’s number, or leave it empty.');
    confirmAction('End their employment?', `${employee.full_name} loses staff access today. Their records and signed contract are kept.${h ? ' Their members move to the officer you named.' : ''}`, 'End employment', async () => {
      const { data, error: e } = await supabase.rpc('offboard_employee', { p_employee: employee.id, p_end_date: exitDate, p_reason: exitReason, p_handover_phone: h });
      if (e) return setError(friendlyError(e));
      setMsg(`Done. ${(data as { members_moved: number }).members_moved} members handed over.`);
      onDone();
    });
  }
  const officers = staff.filter((s) => s.status === 'active' && s.id !== employee?.id);

  return (
    <>
      <Heading action="Back" onAction={onDone}>{employee ? employee.full_name : 'New staff member'}</Heading>
      <Card>
        <Field label="Full name" value={f.full_name} onChangeText={set('full_name')} autoCapitalize="words" />
        <Field label="Phone" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" placeholder="0712 345 678" />
        <Field label="Job title" value={f.job_title} onChangeText={set('job_title')} />
        <Segmented label="Type" value={f.employment_type} onChange={set('employment_type')}
          options={[{ value: 'permanent', label: 'Permanent' }, { value: 'probation', label: 'Probation' }, { value: 'fixed_term', label: 'Fixed term' }, { value: 'casual', label: 'Casual' }]} />
        <Field label="Start date (YYYY-MM-DD)" value={f.start_date} onChangeText={set('start_date')} />
      </Card>
      <Card>
        <Segmented label="Pay is set as" value={f.pay_basis} onChange={set('pay_basis')}
          options={[{ value: 'net', label: 'Take-home' }, { value: 'gross', label: 'Gross salary' }, { value: 'stipend', label: 'Stipend' }]} />
        <Field label={f.pay_basis === 'net' ? 'Take-home a month (KSh)' : f.pay_basis === 'stipend' ? 'Stipend a month (KSh)' : 'Basic pay a month (KSh)'}
          value={f.basic} onChangeText={set('basic')} keyboardType="number-pad" />
        {f.pay_basis === 'net' && <Body muted>Pesara works out the gross so they get exactly this after PAYE, NSSF, SHIF and the housing levy.</Body>}
        {f.pay_basis === 'stipend' && <Body muted>Paid in full with no deductions. Check with your accountant: KRA may still treat a stipend for regular work as taxable pay.</Body>}
        <Field label="Allowance a month (KSh, transport and airtime)" value={f.allowance} onChangeText={set('allowance')} keyboardType="number-pad" />
        {preview && (
          <View style={{ gap: 2, backgroundColor: colors.greenSoft, borderRadius: 12, padding: 12 }}>
            <Row label="Gross" value={formatKsh(preview.gross_minor)} />
            <Row label="NSSF (6%)" value={`− ${formatKsh(preview.nssf_minor)}`} />
            <Row label="SHIF (2.75%)" value={`− ${formatKsh(preview.shif_minor)}`} />
            <Row label="Housing levy (1.5%)" value={`− ${formatKsh(preview.ahl_minor)}`} />
            <Row label="PAYE after KSh 2,400 relief" value={`− ${formatKsh(preview.paye_minor)}`} />
            <Row label="Take-home" value={formatKsh(preview.net_minor)} strong />
            <Row label="Cost to Pesara (plus employer NSSF, levy, NITA)" value={formatKsh(preview.gross_minor + preview.employer_nssf_minor + preview.employer_ahl_minor + preview.nita_minor)} />
          </View>
        )}
        <Segmented label="Paid by" value={f.pay_method} onChange={set('pay_method')} options={[{ value: 'mpesa', label: 'M-Pesa' }, { value: 'bank', label: 'Bank' }]} />
        <Field label={f.pay_method === 'bank' ? 'Bank and account number' : 'M-Pesa number (if not their phone)'} value={f.pay_account} onChangeText={set('pay_account')} />
        <Field label="Annual leave days" value={f.leave} onChangeText={set('leave')} keyboardType="number-pad" />
      </Card>
      <Card>
        <Field label="National ID number" value={f.national_id} onChangeText={set('national_id')} keyboardType="number-pad" />
        <Field label="KRA PIN" value={f.kra_pin} onChangeText={set('kra_pin')} autoCapitalize="characters" placeholder="A123456789B" />
        <Field label="NSSF number" value={f.nssf_no} onChangeText={set('nssf_no')} />
        <Field label="SHA number" value={f.sha_no} onChangeText={set('sha_no')} />
      </Card>
      {error && <ErrorText>{error}</ErrorText>}
      {msg && <Text style={{ color: colors.good, fontWeight: '700' }}>{msg}</Text>}
      <Button label="Save" variant="accent" onPress={save} loading={busy} />

      {employee && employee.status === 'active' && (
        <>
          <Heading>Contract</Heading>
          <Card>
            {contract ? <Row label="Employment contract" value={contract.status === 'signed' ? `Signed ${formatDate(contract.signed_at)}` : 'Waiting for their signature'} />
              : <Body muted>Prepares a contract from these details (Employment Act 2007). Draft wording; have your lawyer review it. They sign in the app with an SMS code.</Body>}
            {!contract && <Button label="Prepare their contract" variant="ghost" icon="document-text-outline" onPress={prepareContract} loading={busy} />}
          </Card>

          <Heading>Leaving</Heading>
          <Card>
            <Field label="Last day (YYYY-MM-DD)" value={exitDate} onChangeText={setExitDate} />
            <Field label="Reason" value={exitReason} onChangeText={setExitReason} placeholder="e.g. Resigned" />
            <Field label="Hand their members to (officer's phone, optional)" value={handover} onChangeText={setHandover} keyboardType="phone-pad"
              placeholder={officers[0] ? formatKenyanPhone(officers[0].phone) : '0712 345 678'} />
            <Button label="End employment and remove access" variant="ghost" icon="exit-outline" onPress={offboard} />
            <Body muted>Final pay is the next payroll: it is pro-rated to their last day.</Body>
          </Card>
        </>
      )}
      {employee?.status === 'exited' && <Body muted>{`Left ${formatDate(employee.end_date)}: ${employee.exit_reason ?? ''}`}</Body>}
    </>
  );
}

function PayrollSection({ staff }: { staff: Employee[] }) {
  const [period, setPeriod] = useState(monthStart(0));
  const [run, setRun] = useState<Run | null>(null);
  const [slips, setSlips] = useState<Slip[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paidFrom, setPaidFrom] = useState<'kcb' | 'staff'>('kcb');
  const [ref, setRef] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [paidBy, setPaidBy] = useState<Record<string, number>>({});
  const [one, setOne] = useState<{ amount: string; ref: string; from: 'kcb' | 'staff' }>({ amount: '', ref: '', from: 'kcb' });

  const load = useCallback(async () => {
    const { data: r } = await supabase.from('payroll_runs').select('*').eq('period', period).maybeSingle();
    setRun(r as Run | null);
    if (r) {
      const { data: s } = await supabase.from('payslips').select('*').eq('run_id', (r as Run).id);
      setSlips((s as Slip[]) ?? []);
      const ids = ((s as Slip[]) ?? []).map((x) => x.id);
      const { data: pp } = ids.length ? await supabase.from('payslip_payments').select('payslip_id, amount_minor').in('payslip_id', ids) : { data: [] };
      const m: Record<string, number> = {};
      for (const x of (pp as { payslip_id: string; amount_minor: number }[] | null) ?? []) m[x.payslip_id] = (m[x.payslip_id] ?? 0) + Number(x.amount_minor);
      setPaidBy(m);
    } else { setSlips([]); setPaidBy({}); }
  }, [period]);
  useEffect(() => { load(); }, [load]);

  const call = async (fn: string, args: Record<string, unknown>) => {
    setBusy(true); setError(null);
    const { error: e } = await supabase.rpc(fn, args);
    setBusy(false);
    if (e) setError(friendlyError(e)); else load();
  };
  const sum = (k: keyof Slip) => slips.reduce((a, s) => a + Number(s[k] as number), 0);
  const [payDay, setPayDay] = useState<number | null>(null);
  const [newDay, setNewDay] = useState('');
  useEffect(() => { supabase.from('payroll_settings').select('pay_day').maybeSingle().then(({ data }) => setPayDay((data as { pay_day: number } | null)?.pay_day ?? 5)); }, []);
  const payDate = (() => { const d = new Date(period + 'T00:00:00'); return new Date(d.getFullYear(), d.getMonth() + 1, payDay ?? 5); })();
  async function saveDay() {
    const n = Number(newDay);
    if (!(n >= 1 && n <= 28)) return setError('Pick a day from 1 to 28.');
    const { error: e } = await supabase.rpc('set_pay_day', { p_day: n });
    if (e) setError(friendlyError(e)); else { setPayDay(n); setNewDay(''); }
  }
  const name = (id: string) => staff.find((s) => s.id === id)?.full_name ?? 'Staff';

  return (
    <>
      <Segmented label="Month" value={period} onChange={setPeriod}
        options={[{ value: monthStart(-1), label: monthLabel(monthStart(-1)) }, { value: monthStart(0), label: monthLabel(monthStart(0)) }]} />
      <Card>
        <Row label={`Pay for ${monthLabel(period)} is due`} value={payDate.toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })} strong />
        <Body muted>{`Pay day is the ${payDay ?? 5}${payDay === 1 || payDay === 21 ? 'st' : payDay === 2 || payDay === 22 ? 'nd' : payDay === 3 || payDay === 23 ? 'rd' : 'th'} of the next month. You get an SMS 3 days before and on the day.`}</Body>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}><Field label="Change pay day (1 to 28)" value={newDay} onChangeText={setNewDay} keyboardType="number-pad" /></View>
          <Button label="Save" variant="ghost" onPress={saveDay} />
        </View>
      </Card>
      {!run && <Body muted>No payroll this month yet. Nothing posts until you approve.</Body>}
      {(!run || run.status === 'draft') && (
        <Button label={run ? 'Recalculate the draft' : 'Prepare payroll'} icon="calculator-outline" onPress={() => call('prepare_payroll', { p_period: period })} loading={busy} />
      )}
      {run && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Stat dark icon="wallet" label="Take-home to pay" value={formatKsh(sum('net_minor'))} note={`${slips.length} payslips · ${plain(run.status)}`} />
            <Stat icon="business" label="Total cost to Pesara" value={formatKsh(sum('gross_minor') + sum('employer_nssf_minor') + sum('employer_ahl_minor') + sum('nita_minor'))} note="Gross plus employer contributions" />
          </View>
          <Card>
            <Table
              columns={[{ label: 'Staff' }, { label: 'Days', width: 40 }, { label: 'Deducted', width: 76 }, { label: 'Take-home', width: 80 }]}
              rows={slips.map((s) => {
                const ded = Number(s.nssf_minor) + Number(s.shif_minor) + Number(s.ahl_minor) + Number(s.paye_minor) + Number(s.deductions_minor);
                return {
                  key: s.id,
                  cells: [name(s.employee_id), `${s.days_worked}`, formatAmount(ded), formatAmount(s.net_minor)],
                  sub: `${s.pay_basis === 'stipend' ? 'Stipend' : s.pay_basis === 'net' ? 'Take-home pay' : 'Gross salary'}${paidBy[s.id] ? ` · paid ${formatKsh(paidBy[s.id])}` : ''}`,
                  onPress: () => setOpen(open === s.id ? null : s.id),
                  children: open === s.id ? (
                    <View style={{ paddingBottom: 10 }}>
                      <Body muted>{`${s.days_worked} of ${s.days_in_month} days${s.unpaid_leave_days ? `, ${s.unpaid_leave_days} days unpaid leave` : ''}`}</Body>
                      <Row label="Gross pay" value={formatKsh(s.gross_minor)} />
                      <Row label="NSSF (6%)" value={`− ${formatKsh(s.nssf_minor)}`} />
                      <Row label="SHIF (2.75%)" value={`− ${formatKsh(s.shif_minor)}`} />
                      <Row label="Housing levy (1.5%)" value={`− ${formatKsh(s.ahl_minor)}`} />
                      <Row label="PAYE" value={`− ${formatKsh(s.paye_minor)}`} />
                      {s.deductions.map((d, i) => <Row key={i} label={d.label} value={`− ${formatKsh(d.amount_minor)}`} />)}
                      <Row label="Take-home" value={formatKsh(s.net_minor)} strong />
                      {run.status !== 'draft' && <DownloadButton label="Download payslip (PDF)" run={() => downloadPayslip(s.id)} />}
                      {run.status === 'approved' && Number(s.net_minor) - (paidBy[s.id] ?? 0) > 0 && (
                        <View style={{ gap: 8, marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.line }}>
                          <Text style={{ fontWeight: '800', color: colors.ink }}>{`Pay ${name(s.employee_id)} now`}</Text>
                          <Body muted>{`Still to pay: ${formatKsh(Number(s.net_minor) - (paidBy[s.id] ?? 0))}`}</Body>
                          <Field label="Amount (KSh)" value={one.amount} onChangeText={(v) => setOne({ ...one, amount: v })} keyboardType="numeric"
                            placeholder={String(Math.floor((Number(s.net_minor) - (paidBy[s.id] ?? 0)) / 100))} />
                          <Field label="KCB or M-Pesa reference" value={one.ref} onChangeText={(v) => setOne({ ...one, ref: v })} autoCapitalize="characters" />
                          <Segmented<'kcb' | 'staff'> label="Paid from" value={one.from} onChange={(v) => setOne({ ...one, from: v })}
                            options={[{ value: 'kcb', label: 'Pesara KCB' }, { value: 'staff', label: 'My own M-Pesa' }]} />
                          <Button label="Pay this person" variant="accent" loading={busy} onPress={async () => {
                            const left = Number(s.net_minor) - (paidBy[s.id] ?? 0);
                            const amt = one.amount.trim() ? Math.round(Number(one.amount.replace(/,/g, '')) * 100) : left;
                            if (!(amt > 0)) return setError('Enter the amount.');
                            await call('pay_payslip', { p_slip: s.id, p_amount_minor: amt, p_ref: one.ref, p_paid_from: one.from });
                            setOne({ amount: '', ref: '', from: one.from });
                          }} />
                        </View>
                      )}
                    </View>
                  ) : undefined,
                };
              })}
              total={['Total', '', formatAmount(slips.reduce((a, s) => a + Number(s.nssf_minor) + Number(s.shif_minor) + Number(s.ahl_minor) + Number(s.paye_minor) + Number(s.deductions_minor), 0)), formatAmount(sum('net_minor'))]}
            />
            <Body muted>Amounts in KSh. Tap a name for the full payslip.</Body>
            <DownloadButton label="Download payroll report (PDF)" run={() => downloadPayrollReport(run.id)} />
          </Card>
          <Card>
            <Text style={{ fontWeight: '700', color: colors.ink }}>Pay to the government by the 9th of next month</Text>
            <Row label="PAYE (KRA)" value={formatKsh(sum('paye_minor'))} />
            <Row label="Housing levy, both shares (KRA)" value={formatKsh(sum('ahl_minor') + sum('employer_ahl_minor'))} />
            <Row label="NSSF, both shares" value={formatKsh(sum('nssf_minor') + sum('employer_nssf_minor'))} />
            <Row label="SHIF (SHA)" value={formatKsh(sum('shif_minor'))} />
            <Row label="NITA" value={formatKsh(sum('nita_minor'))} />
          </Card>
          {run.status === 'draft' && slips.length > 0 && (
            <Button label="Approve payroll" variant="accent" icon="checkmark-done-outline" loading={busy}
              onPress={() => confirmAction('Approve payroll?', 'The cost goes into the books and each person gets an SMS that their payslip is ready.', 'Approve', () => call('approve_payroll', { p_run: run.id }))} />
          )}
          {run.status === 'approved' && (
            <Card>
              <Text style={{ fontWeight: '800', color: colors.ink }}>Mark salaries paid</Text>
              <Body muted>Paste the bank or M-Pesa messages for the salaries you sent. Payments already in the books are matched by their reference, so nothing is counted twice.</Body>
              <Field label="" value={ref} onChangeText={setRef} multiline numberOfLines={ref ? 5 : 2} placeholder="Paste the messages, or type the reference" />
              <Segmented<'kcb' | 'staff'> label="Paid from" value={paidFrom} onChange={setPaidFrom}
                options={[{ value: 'kcb', label: 'Pesara KCB' }, { value: 'staff', label: 'My own M-Pesa' }]} />
              {Object.keys(paidBy).length > 0 && <Body muted>{`Already paid person by person: ${formatKsh(Object.values(paidBy).reduce((a, b) => a + b, 0))}. This pays the rest: ${formatKsh(sum('net_minor') - Object.values(paidBy).reduce((a, b) => a + b, 0))}.`}</Body>}
              <Button label="Mark salaries paid" variant="accent" onPress={() => call('mark_payroll_paid', { p_run: run.id, p_paid_from: paidFrom, p_ref: ref })} loading={busy} />
            </Card>
          )}
          {run.status === 'paid' && <Pill label={`Paid ${formatDate(run.paid_at)} from ${run.paid_from === 'kcb' ? 'Pesara KCB' : 'own M-Pesa'}`} tone="good" />}
        </>
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </>
  );
}

function TargetsSection() {
  const [period, setPeriod] = useState(monthStart(0));
  const [rows, setRows] = useState<Score[] | null>(null);
  const [edit, setEdit] = useState<Record<string, { reg: string; col: string; pct: string }>>({});
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    supabase.rpc('staff_scorecard', { p_period: period }).then(({ data, error: e }) => { if (e) setError(friendlyError(e)); else setRows((data as Score[]) ?? []); });
  }, [period]);
  useEffect(() => { load(); }, [load]);

  async function save(r: Score) {
    const x = edit[r.id];
    if (!x) return;
    const { error: e } = await supabase.rpc('set_staff_target', { p_employee: r.id, p_period: period, p_registrations: Number(x.reg) || 0,
      p_collected_minor: shillingsToMinor(x.col || '0') ?? 0, p_on_time_pct: Number(x.pct) || 0, p_note: null });
    if (e) setError(friendlyError(e)); else { setEdit((all) => { const n = { ...all }; delete n[r.id]; return n; }); load(); }
  }
  const bar = (done: number, target: number | null) => (target ? `${done} of ${target} · ${Math.round((done / target) * 100)}%` : String(done));

  return (
    <>
      <Segmented label="Month" value={period} onChange={setPeriod}
        options={[{ value: monthStart(-1), label: monthLabel(monthStart(-1)) }, { value: monthStart(0), label: monthLabel(monthStart(0)) }]} />
      {!rows ? <Loading /> : rows.map((r) => {
        const x = edit[r.id];
        return (
          <Card key={r.id}>
            <Text style={{ fontWeight: '800', color: colors.ink }}>{r.full_name}</Text>
            <Row label="Members registered" value={bar(r.registrations, r.target_registrations)} />
            <Row label="Client payments collected" value={r.target_collected_minor ? `${formatKsh(r.collected_minor)} of ${formatKsh(r.target_collected_minor)}` : formatKsh(r.collected_minor)} />
            <Row label="Paid on time" value={`${r.on_time_pct == null ? '—' : r.on_time_pct + '%'}${r.target_on_time_pct != null ? ` (target ${r.target_on_time_pct}%)` : ''}`} />
            {x ? (
              <>
                <Field label="Target: members to register" value={x.reg} onChangeText={(v) => setEdit((a) => ({ ...a, [r.id]: { ...x, reg: v } }))} keyboardType="number-pad" />
                <Field label="Target: client payments (KSh)" value={x.col} onChangeText={(v) => setEdit((a) => ({ ...a, [r.id]: { ...x, col: v } }))} keyboardType="number-pad" />
                <Field label="Target: paid on time (%)" value={x.pct} onChangeText={(v) => setEdit((a) => ({ ...a, [r.id]: { ...x, pct: v } }))} keyboardType="number-pad" />
                <Button label="Save targets" variant="ghost" onPress={() => save(r)} />
              </>
            ) : (
              <Pressable onPress={() => setEdit((a) => ({ ...a, [r.id]: { reg: String(r.target_registrations ?? ''), col: r.target_collected_minor ? sh(r.target_collected_minor) : '', pct: String(r.target_on_time_pct ?? 95) } }))}>
                <Text style={{ color: colors.green, fontWeight: '700' }}>{r.target_registrations != null ? 'Change targets' : 'Set targets'}</Text>
              </Pressable>
            )}
          </Card>
        );
      })}
      {error && <ErrorText>{error}</ErrorText>}
    </>
  );
}

function LeaveSection({ staff }: { staff: Employee[] }) {
  const [rows, setRows] = useState<Leave[] | null>(null);
  const [bal, setBal] = useState<Record<string, { accrued: number; used: number; left: number }>>({});
  const [error, setError] = useState<string | null>(null);
  const [rec, setRec] = useState({ who: '', kind: 'annual', from: '', to: '', reason: '' });
  const active = staff.filter((s) => s.status === 'active');
  const name = (id: string) => staff.find((s) => s.id === id)?.full_name ?? 'Staff';
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('leave_requests').select('*').neq('status', 'cancelled').order('start_date', { ascending: false }).limit(60);
    if (e) return setError(friendlyError(e));
    setRows((data as Leave[]) ?? []);
    const out: Record<string, { accrued: number; used: number; left: number }> = {};
    await Promise.all(active.map(async (s) => { const { data: b } = await supabase.rpc('leave_balance', { p_employee: s.id }); if (b) out[s.id] = b as never; }));
    setBal(out);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staff]);
  useEffect(() => { load(); }, [load]);

  const decide = (l: Leave, ok: boolean) => confirmAction(ok ? 'Approve this leave?' : 'Decline this leave?', `${name(l.employee_id)}: ${l.days} days, ${formatDate(l.start_date)} to ${formatDate(l.end_date)}. They get an SMS.`,
    ok ? 'Approve' : 'Decline', async () => {
      const { error: e } = await supabase.rpc('decide_leave', { p_id: l.id, p_approve: ok, p_note: null });
      if (e) setError(friendlyError(e)); else load();
    });
  async function record() {
    setError(null);
    if (!rec.who) return setError('Pick who the leave is for.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.from) || !/^\d{4}-\d{2}-\d{2}$/.test(rec.to)) return setError('Dates as YYYY-MM-DD.');
    const { error: e } = await supabase.rpc('request_leave', { p_kind: rec.kind, p_start: rec.from, p_end: rec.to, p_reason: rec.reason, p_employee: rec.who });
    if (e) return setError(friendlyError(e));
    setRec({ who: '', kind: 'annual', from: '', to: '', reason: '' }); load();
  }
  async function cancel(l: Leave) {
    const { error: e } = await supabase.rpc('cancel_leave', { p_id: l.id });
    if (e) setError(friendlyError(e)); else load();
  }
  if (!rows) return <Loading />;
  const pending = rows.filter((r) => r.status === 'pending');
  const kind = (k: string) => LEAVE_KINDS.find((x) => x.value === k)?.label ?? k;
  return (
    <>
      <Heading>{pending.length ? `Waiting for you (${pending.length})` : 'Nothing waiting'}</Heading>
      {pending.map((l) => (
        <Card key={l.id}>
          <Text style={{ fontWeight: '800', color: colors.ink }}>{`${name(l.employee_id)} · ${kind(l.kind)} leave`}</Text>
          <Body muted>{`${l.days} days, ${formatDate(l.start_date)} to ${formatDate(l.end_date)}${l.reason ? ` · ${l.reason}` : ''}`}</Body>
          {l.kind === 'annual' && bal[l.employee_id] && <Body muted>{`Annual leave earned so far: ${bal[l.employee_id].accrued} days, used ${bal[l.employee_id].used}`}</Body>}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}><Button label="Approve" variant="accent" onPress={() => decide(l, true)} /></View>
            <View style={{ flex: 1 }}><Button label="Decline" variant="ghost" onPress={() => decide(l, false)} /></View>
          </View>
        </Card>
      ))}

      <Heading>Record leave for someone</Heading>
      <Card>
        <Segmented label="Who" value={rec.who} onChange={(v) => setRec((r) => ({ ...r, who: v }))} options={active.map((s) => ({ value: s.id, label: s.full_name.split(' ')[0] }))} />
        <Segmented label="Type" value={rec.kind} onChange={(v) => setRec((r) => ({ ...r, kind: v }))} options={LEAVE_KINDS} />
        <Field label="First day (YYYY-MM-DD)" value={rec.from} onChangeText={(v) => setRec((r) => ({ ...r, from: v }))} />
        <Field label="Last day (YYYY-MM-DD)" value={rec.to} onChangeText={(v) => setRec((r) => ({ ...r, to: v }))} />
        <Field label="Note (optional)" value={rec.reason} onChangeText={(v) => setRec((r) => ({ ...r, reason: v }))} />
        <Button label="Record leave" variant="ghost" icon="calendar-outline" onPress={record} />
        <Body muted>Unpaid leave is taken off that month's pay. Sundays are not counted.</Body>
      </Card>

      <Heading>Leave balances this year</Heading>
      <Card>
        <Table columns={[{ label: 'Staff' }, { label: 'Earned', width: 58 }, { label: 'Used', width: 46 }, { label: 'Left', width: 46 }]}
          rows={active.map((s) => ({ key: s.id, cells: [s.full_name, bal[s.id] ? String(bal[s.id].accrued) : '—', bal[s.id] ? String(bal[s.id].used) : '—', bal[s.id] ? String(bal[s.id].left) : '—'] }))} />
        <Body muted>Annual leave is earned month by month (21 days a year is 1.75 a month).</Body>
      </Card>

      <Heading>Recent leave</Heading>
      {rows.filter((r) => r.status !== 'pending').map((l) => (
        <Card key={l.id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
            <Text style={{ fontWeight: '700', color: colors.ink, flex: 1 }}>{`${name(l.employee_id)} · ${kind(l.kind)}`}</Text>
            <Pill label={l.status === 'approved' ? 'Approved' : 'Declined'} tone={l.status === 'approved' ? 'good' : undefined} />
          </View>
          <Body muted>{`${l.days} days, ${formatDate(l.start_date)} to ${formatDate(l.end_date)}`}</Body>
          {l.status === 'approved' && <Pressable onPress={() => confirmAction('Cancel this leave?', 'It comes off their record.', 'Cancel leave', () => cancel(l))}>
            <Text style={{ color: colors.green, fontWeight: '700' }}>Cancel</Text></Pressable>}
        </Card>
      ))}
      {error && <ErrorText>{error}</ErrorText>}
    </>
  );
}
