// Admin → Staff: staff files, employment contracts, monthly payroll, targets and leaving.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Stat } from '@/components/admin-panels';
import { Body, Button, Card, ErrorText, Field, Heading, Loading, Pill, Row, Segmented } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { friendlyError } from '@/lib/errors';
import { formatDate, formatKsh, shillingsToMinor } from '@/lib/money';
import { formatKenyanPhone, normalizeKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Employee = {
  id: string; profile_id: string | null; full_name: string; phone: string; job_title: string; employment_type: string; start_date: string;
  end_date: string | null; status: 'active' | 'exited'; national_id: string | null; kra_pin: string | null; nssf_no: string | null; sha_no: string | null;
  basic_salary_minor: number; allowance_minor: number; pay_method: 'mpesa' | 'bank'; pay_account: string | null; annual_leave_days: number;
  exit_reason: string | null;
};
type Contract = { id: string; employee_id: string; status: string; signed_at: string | null };
type Run = { id: string; period: string; status: 'draft' | 'approved' | 'paid'; paid_from: string | null; paid_ref: string | null; paid_at: string | null };
type Slip = {
  id: string; employee_id: string; days_worked: number; days_in_month: number; gross_minor: number; nssf_minor: number; shif_minor: number; ahl_minor: number;
  paye_minor: number; deductions: { label: string; amount_minor: number }[]; deductions_minor: number; net_minor: number;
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

export function StaffPanel() {
  const [staff, setStaff] = useState<Employee[] | null>(null);
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [editing, setEditing] = useState<Employee | 'new' | null>(null);
  const [section, setSection] = useState<'people' | 'payroll' | 'targets'>('people');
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
        options={[{ value: 'people', label: 'People' }, { value: 'payroll', label: 'Payroll' }, { value: 'targets', label: 'Targets' }]} />
      {section === 'people' && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Stat dark icon="people" label="Staff" value={String(active.length)} note={`${staff.length - active.length} have left`} />
            <Stat icon="cash" label="Monthly pay (gross)" value={formatKsh(monthly)} note="Basic plus allowances" />
          </View>
          {active.some((s) => !Number(s.basic_salary_minor) && !Number(s.allowance_minor)) && (
            <Body muted>Staff with no pay set are left out of payroll. Open each one and add their pay.</Body>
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
                <Row label="Pay a month" value={Number(s.basic_salary_minor) + Number(s.allowance_minor) ? formatKsh(Number(s.basic_salary_minor) + Number(s.allowance_minor)) : 'Not set'} />
              </Card>
            );
          })}
        </>
      )}
      {section === 'payroll' && <PayrollSection staff={staff} />}
      {section === 'targets' && <TargetsSection />}
    </>
  );
}

function EmployeeForm({ employee, contract, staff, onDone }: { employee: Employee | null; contract: Contract | null; staff: Employee[]; onDone: () => void }) {
  const [f, setF] = useState({
    full_name: employee?.full_name ?? '', phone: employee ? formatKenyanPhone(employee.phone) : '', job_title: employee?.job_title ?? 'Field officer',
    employment_type: employee?.employment_type ?? 'permanent', start_date: employee?.start_date ?? new Date().toISOString().slice(0, 10),
    national_id: employee?.national_id ?? '', kra_pin: employee?.kra_pin ?? '', nssf_no: employee?.nssf_no ?? '', sha_no: employee?.sha_no ?? '',
    basic: employee ? sh(employee.basic_salary_minor) : '', allowance: employee ? sh(employee.allowance_minor) : '',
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

  const gross = (shillingsToMinor(f.basic || '0') ?? 0) + (shillingsToMinor(f.allowance || '0') ?? 0);
  useEffect(() => {
    if (!gross) { setPreview(null); return; }
    let live = true;
    supabase.rpc('payroll_calc', { p_gross: gross }).then(({ data }) => { if (live) setPreview(data as Record<string, number>); });
    return () => { live = false; };
  }, [gross]);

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
      pay_method: f.pay_method, pay_account: f.pay_account, annual_leave_days: Number(f.leave) || 21,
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
        <Field label="Basic pay a month (KSh)" value={f.basic} onChangeText={set('basic')} keyboardType="number-pad" />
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
  const [paidFrom, setPaidFrom] = useState<'kcb' | 'staff'>('staff');
  const [ref, setRef] = useState('');

  const load = useCallback(async () => {
    const { data: r } = await supabase.from('payroll_runs').select('*').eq('period', period).maybeSingle();
    setRun(r as Run | null);
    if (r) {
      const { data: s } = await supabase.from('payslips').select('*').eq('run_id', (r as Run).id);
      setSlips((s as Slip[]) ?? []);
    } else setSlips([]);
  }, [period]);
  useEffect(() => { load(); }, [load]);

  const call = async (fn: string, args: Record<string, unknown>) => {
    setBusy(true); setError(null);
    const { error: e } = await supabase.rpc(fn, args);
    setBusy(false);
    if (e) setError(friendlyError(e)); else load();
  };
  const sum = (k: keyof Slip) => slips.reduce((a, s) => a + Number(s[k] as number), 0);
  const name = (id: string) => staff.find((s) => s.id === id)?.full_name ?? 'Staff';

  return (
    <>
      <Segmented label="Month" value={period} onChange={setPeriod}
        options={[{ value: monthStart(-1), label: monthLabel(monthStart(-1)) }, { value: monthStart(0), label: monthLabel(monthStart(0)) }]} />
      {!run && <Body muted>No payroll for this month yet. Preparing it works out every payslip; nothing is posted until you approve.</Body>}
      {(!run || run.status === 'draft') && (
        <Button label={run ? 'Recalculate the draft' : 'Prepare payroll'} icon="calculator-outline" onPress={() => call('prepare_payroll', { p_period: period })} loading={busy} />
      )}
      {run && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Stat dark icon="wallet" label="Take-home to pay" value={formatKsh(sum('net_minor'))} note={`${slips.length} payslips · ${run.status}`} />
            <Stat icon="business" label="Total cost to Pesara" value={formatKsh(sum('gross_minor') + sum('employer_nssf_minor') + sum('employer_ahl_minor') + sum('nita_minor'))} note="Gross plus employer contributions" />
          </View>
          {slips.map((s) => (
            <Card key={s.id}>
              <Text style={{ fontWeight: '800', color: colors.ink }}>{name(s.employee_id)}</Text>
              {s.days_worked < s.days_in_month && <Body muted>{`${s.days_worked} of ${s.days_in_month} days`}</Body>}
              <Row label="Gross" value={formatKsh(s.gross_minor)} />
              <Row label="NSSF · SHIF · Housing levy" value={`${formatKsh(s.nssf_minor)} · ${formatKsh(s.shif_minor)} · ${formatKsh(s.ahl_minor)}`} />
              <Row label="PAYE" value={formatKsh(s.paye_minor)} />
              {s.deductions.map((d, i) => <Row key={i} label={d.label} value={`− ${formatKsh(d.amount_minor)}`} />)}
              <Row label="Take-home" value={formatKsh(s.net_minor)} strong />
            </Card>
          ))}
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
              <Segmented<'kcb' | 'staff'> label="Paid from" value={paidFrom} onChange={setPaidFrom}
                options={[{ value: 'staff', label: 'My own M-Pesa' }, { value: 'kcb', label: 'Pesara KCB' }]} />
              <Field label="M-Pesa or bank reference" value={ref} onChangeText={setRef} autoCapitalize="characters" />
              <Button label="Mark salaries paid" variant="accent" onPress={() => call('mark_payroll_paid', { p_run: run.id, p_paid_from: paidFrom, p_ref: ref })} loading={busy} />
              <Body muted>Staff Duka Stock deductions are then applied to their orders as payments.</Body>
            </Card>
          )}
          {run.status === 'paid' && <Pill label={`Paid ${formatDate(run.paid_at)} · ${run.paid_ref ?? ''}`} tone="good" />}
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
