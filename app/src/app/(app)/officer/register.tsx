import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { TopChips, TopTitle } from '@/components/top';

import { FeeCard } from '@/components/fee-card';
import { OnboardingForm } from '@/components/onboarding-form';
import { Body, Button, Card, ErrorText, Field, Heading, ProgressBar, ScrollScreen } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { formatKenyanPhone, normalizeKenyanPhone } from '@/lib/phone';
import { createMemberClient, supabase } from '@/lib/supabase';
import type { MemberFee } from '@/lib/types';
import { colors } from '@/theme';
import { useT } from '@/lib/i18n';

type Step = 'phone' | 'code' | 'details' | 'pay' | 'done';
const STEPS: Step[] = ['phone', 'code', 'details', 'pay', 'done'];

// A field officer registers a member on the officer's own phone.
// The member proves the number is theirs (and agrees) by reading out the SMS code.
// Everything after that runs in a separate, in-memory session for the member.
export default function RegisterMember() {
  const t = useT();
  const member = useRef(createMemberClient()).current;
  const [step, setStep] = useState<Step>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [phone, setPhone] = useState('');
  const [token, setToken] = useState('');
  const [code, setCode] = useState('');
  const [uid, setUid] = useState('');
  const [name, setName] = useState<string | null>(null);
  const [fee, setFee] = useState<MemberFee | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Never leave the member signed in on the officer's phone.
  useEffect(() => () => { member.auth.signOut({ scope: 'local' }); }, [member]);

  async function sendCode() {
    setError(null);
    const p = normalizeKenyanPhone(phoneInput);
    if (!p) return setError(t('Enter the member’s Kenyan mobile number, e.g. 0712 345 678.'));
    setBusy(true);
    const { data: regToken, error: e1 } = await supabase.rpc('start_registration', { p_phone: p });
    if (e1) { setBusy(false); return setError(friendlyError(e1)); }
    const { error: e2 } = await member.auth.signInWithOtp({ phone: p });
    setBusy(false);
    if (e2) return setError(t('We could not send the SMS code. Check the number and try again.'));
    setPhone(p);
    setToken(regToken as string);
    setStep('code');
  }

  async function confirmCode() {
    setError(null);
    if (!/^\d{6}$/.test(code.trim())) return setError(t('The code has 6 digits.'));
    setBusy(true);
    const { data, error: e1 } = await member.auth.verifyOtp({ phone, token: code.trim(), type: 'sms' });
    if (e1 || !data.session) { setBusy(false); return setError(t('That code is wrong or has expired. Check with the member or resend it.')); }
    const { error: e2 } = await member.rpc('claim_registration', { p_token: token });
    if (e2) { setBusy(false); return setError(friendlyError(e2)); }
    const { data: p } = await member.from('profiles').select('full_name').eq('id', data.session.user.id).single();
    setBusy(false);
    setUid(data.session.user.id);
    setName((p as { full_name: string | null } | null)?.full_name ?? null);
    setStep('details');
  }

  async function loadFee() {
    const { data } = await member.from('member_fees').select('*').eq('member_id', uid).eq('kind', 'registration').maybeSingle();
    setFee(data as MemberFee | null);
  }

  async function finish() {
    await member.auth.signOut({ scope: 'local' });
    setStep('done');
  }

  return (
    <ScrollScreen title={t('Register a member')} top={<View style={{ gap: 14 }}>
      <TopTitle icon="person-add-outline" title={step === 'done' ? t('Registration sent for review') : t('Full registration')}
        sub={step === 'done' ? t('We will SMS {phone} once approved.', { phone: formatKenyanPhone(phone) }) : t('Use the member’s own phone. They get an SMS code.')} />
      <TopChips items={[
        { icon: 'call-outline', label: t('Phone'), done: STEPS.indexOf(step) > 1 },
        { icon: 'card-outline', label: t('ID and selfie'), done: STEPS.indexOf(step) > 2 },
        { icon: 'cash-outline', label: t('KSh 600 fee'), done: step === 'done' },
      ]} />
    </View>}>

      {step === 'phone' && (
        <>
          <Heading>{t('Member’s phone number')}</Heading>
          <Field label={t('Phone number')} value={phoneInput} onChangeText={setPhoneInput} keyboardType="phone-pad" placeholder="0712 345 678" />
          {error && <ErrorText>{error}</ErrorText>}
          <Button label={t('Send code to the member')} onPress={sendCode} loading={busy} icon="chatbox-ellipses-outline" />
        </>
      )}

      {step === 'code' && (
        <>
          <Heading>{t('Ask the member for the code')}</Heading>
          <Body muted>{t('We sent a 6-digit code to {phone}. By reading it to you, the member confirms the number is theirs and agrees to open a Pesara account.', { phone: formatKenyanPhone(phone) })}</Body>
          <Field label={t('6-digit code')} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} />
          {error && <ErrorText>{error}</ErrorText>}
          <Button label={t('Confirm')} onPress={confirmCode} loading={busy} />
          <Button label={t('Resend code')} variant="ghost" onPress={() => member.auth.signInWithOtp({ phone })} />
          <Button label={t('Use a different number')} variant="ghost" onPress={() => { setCode(''); setStep('phone'); }} />
        </>
      )}

      {step === 'details' && (
        <OnboardingForm client={member} uid={uid} initialName={name} assisted
          onSubmitted={async () => { await loadFee(); setStep('pay'); }} />
      )}

      {step === 'pay' && (
        <>
          <Heading>{t('Registration fee')}</Heading>
          <Body muted>{t('The member pays KSh 600 below, or you collect it with Send collections.')}</Body>
          {fee ? <FeeCard fee={fee} client={member} onPaid={loadFee} /> : <Body muted>{t('Loading…')}</Body>}
          <Button label={fee?.status === 'due' ? t('Finish (I collected it, or they will pay later)') : t('Finish')} variant={fee?.status === 'due' ? 'ghost' : 'primary'} onPress={finish} />
        </>
      )}

      {step === 'done' && (
        <Card>
          <Button label={t('Register another member')} onPress={() => router.replace('/officer/register')} />
          <Button label={t('Back to my list')} variant="ghost" onPress={() => router.replace('/officer')} />
        </Card>
      )}
    </ScrollScreen>
  );
}
