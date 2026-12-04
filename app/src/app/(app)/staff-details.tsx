// Profile → My staff details: each staff member fills in what payroll needs, once, on their phone.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { ToggleRow } from '@/components/toggle';
import { Body, Button, Card, Empty, ErrorText, Field, Loading, ScrollScreen, Segmented, goBack } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { TopChips, TopTitle, TopSkeleton } from '@/components/top';
import { View } from 'react-native';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';

type Row = { national_id: string | null; date_of_birth: string | null; kra_pin: string | null; nssf_no: string | null; sha_no: string | null;
  pay_method: 'mpesa' | 'bank'; pay_account: string | null; next_of_kin_name: string | null; next_of_kin_phone: string | null; details_at: string | null };

export default function StaffDetails() {
  const { session } = useAuth();
  const t = useT();
  const [row, setRow] = useState<Row | null | undefined>(undefined);
  const [f, setF] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    const { data } = await supabase.from('employees')
      .select('national_id, date_of_birth, kra_pin, nssf_no, sha_no, pay_method, pay_account, next_of_kin_name, next_of_kin_phone, details_at')
      .eq('profile_id', session.user.id).eq('status', 'active').maybeSingle();
    const r = (data as Row | null) ?? null;
    setRow(r);
    if (r) setF({
      national_id: r.national_id ?? '', date_of_birth: r.date_of_birth ?? '', kra_pin: r.kra_pin ?? '', nssf_no: r.nssf_no ?? '', sha_no: r.sha_no ?? '',
      pay_method: r.pay_method ?? 'mpesa', pay_account: r.pay_method === 'mpesa' && r.pay_account ? formatKenyanPhone(r.pay_account) : r.pay_account ?? '',
      next_of_kin_name: r.next_of_kin_name ?? '', next_of_kin_phone: r.next_of_kin_phone ? formatKenyanPhone(r.next_of_kin_phone) : '',
    });
    setConsent(!!r?.details_at);
  }, [session]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const set = (k: string) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  async function save() {
    setBusy(true); setError(null);
    const { error: e } = await supabase.rpc('save_my_staff_details', { p: { ...f, consent } });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    goBack();
  }

  if (row === undefined) return <ScrollScreen title={t('My staff details')} top={<TopSkeleton />}><Loading /></ScrollScreen>;
  if (!row) return <ScrollScreen title={t('My staff details')}><Empty icon="briefcase-outline" title={t('No staff record')} body={t('Ask Pesara to add you as staff.')} /></ScrollScreen>;

  const bank = f.pay_method === 'bank';
  return (
    <ScrollScreen title={t('My staff details')} top={<View style={{ gap: 14 }}>
      <TopTitle icon="lock-closed-outline" title={t('For payroll')} sub={t('Needed once for payroll. Only you and finance see them.')} />
      <TopChips items={[
        { label: 'KRA', done: !!f.kra_pin }, { label: 'NSSF', done: !!f.nssf_no }, { label: 'SHA', done: !!f.sha_no },
        { label: t('Pay'), done: !!f.pay_account }, { label: t('Next of kin'), done: !!f.next_of_kin_name },
      ]} />
    </View>}>
      <Card>
        <Field label={t('ID number')} value={f.national_id} onChangeText={set('national_id')} keyboardType="number-pad" />
        <Field label={t('Date of birth')} hint="YYYY-MM-DD" value={f.date_of_birth} onChangeText={set('date_of_birth')} placeholder="1995-06-30" />
        <Field label={t('KRA PIN')} value={f.kra_pin} onChangeText={set('kra_pin')} autoCapitalize="characters" placeholder="A012345678Z" />
        <Field label={t('NSSF number')} value={f.nssf_no} onChangeText={set('nssf_no')} />
        <Field label={t('SHA number')} value={f.sha_no} onChangeText={set('sha_no')} />
      </Card>
      <Card>
        <Segmented label={t('Paid by')} value={(f.pay_method ?? 'mpesa') as 'mpesa' | 'bank'} onChange={set('pay_method')}
          options={[{ value: 'mpesa', label: 'M-Pesa' }, { value: 'bank', label: t('Bank') }]} />
        <Field label={bank ? t('Bank, branch and account number') : t('M-Pesa number')} value={f.pay_account} onChangeText={set('pay_account')}
          keyboardType={bank ? 'default' : 'phone-pad'} placeholder={bank ? 'KCB, Moi Avenue, 1234567890' : '07XX XXX XXX'} />
      </Card>
      <Card>
        <Field label={t('Next of kin')} value={f.next_of_kin_name} onChangeText={set('next_of_kin_name')} autoCapitalize="words" />
        <Field label={t('Next of kin phone')} value={f.next_of_kin_phone} onChangeText={set('next_of_kin_phone')} keyboardType="phone-pad" placeholder="07XX XXX XXX" />
      </Card>
      <ToggleRow icon="shield-checkmark-outline" title={t('These details are correct')} subtitle={t('Pesara may keep them for payroll, KRA, NSSF and SHA')} value={consent} onChange={setConsent} />
      {error && <ErrorText>{error}</ErrorText>}
      <Button label={t('Save')} loading={busy} onPress={save} />
    </ScrollScreen>
  );
}
