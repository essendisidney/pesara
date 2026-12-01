import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';

import { OnboardingForm } from '@/components/onboarding-form';
import { Body, Button, Card, ErrorText, Field, Heading, ScrollScreen } from '@/components/ui';
import { formatKenyanPhone, normalizeKenyanPhone } from '@/lib/phone';
import { createMemberClient } from '@/lib/supabase';
import { colors } from '@/theme';
import { useT } from '@/lib/i18n';

type Step = 'phone' | 'code' | 'details' | 'done';

// An officer finishes an approved client's missing ID details with the client present.
// The client reads out the SMS code, then everything runs in a separate in-memory session for the client.
export default function FinishDetails() {
  const t = useT();
  const params = useLocalSearchParams<{ phone?: string; name?: string }>();
  const member = useRef(createMemberClient()).current;
  const [step, setStep] = useState<Step>('phone');
  const [phoneInput, setPhoneInput] = useState(params.phone ? formatKenyanPhone(params.phone) : '');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [uid, setUid] = useState('');
  const [name, setName] = useState<string | null>(params.name ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Never leave the client signed in on the officer's phone.
  useEffect(() => () => { member.auth.signOut({ scope: 'local' }); }, [member]);

  async function sendCode() {
    setError(null);
    const p = normalizeKenyanPhone(phoneInput);
    if (!p) return setError(t('Enter a valid Kenyan phone number.'));
    setBusy(true);
    const { error: e } = await member.auth.signInWithOtp({ phone: p, options: { shouldCreateUser: false } });
    setBusy(false);
    if (e) return setError(t('We could not send the SMS code. Check the number and try again.'));
    setPhone(p);
    setStep('code');
  }

  async function confirmCode() {
    setError(null);
    setBusy(true);
    if (!/^\d{6}$/.test(code.trim())) { setBusy(false); return setError(t('The code has 6 digits.')); }
    const { data, error: e } = await member.auth.verifyOtp({ phone, token: code.trim(), type: 'sms' });
    if (e || !data.user) { setBusy(false); return setError(t('That code is wrong or has expired. Check with the member or resend it.')); }
    const { data: prof } = await member.from('profiles').select('full_name').eq('id', data.user.id).single();
    setBusy(false);
    if (prof?.full_name) setName(prof.full_name);
    setUid(data.user.id);
    setStep('details');
  }

  async function finish() {
    await member.auth.signOut({ scope: 'local' }).catch(() => undefined);
    setStep('done');
  }

  return (
    <ScrollScreen title={t('Finish client details')}>
      {step === 'phone' && (
        <>
          <Heading>{name ?? t('Client’s phone number')}</Heading>
          <Body muted>{t('Do this with the client next to you. We send a 6-digit code to their phone; they read it to you.')}</Body>
          <Field label={t('Phone number')} value={phoneInput} onChangeText={setPhoneInput} keyboardType="phone-pad" placeholder="0712 345 678" />
          {error && <ErrorText>{error}</ErrorText>}
          <Button label={t('Send code to the client')} onPress={sendCode} loading={busy} icon="chatbox-ellipses-outline" />
        </>
      )}
      {step === 'code' && (
        <>
          <Heading>{t('Ask the client for the code')}</Heading>
          <Body muted>{t('We sent a 6-digit code to {phone}.', { phone: formatKenyanPhone(phone) })}</Body>
          <Field label={t('6-digit code')} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} />
          {error && <ErrorText>{error}</ErrorText>}
          <Button label={t('Confirm')} onPress={confirmCode} loading={busy} />
          <Button label={t('Resend code')} variant="ghost" onPress={() => member.auth.signInWithOtp({ phone, options: { shouldCreateUser: false } })} />
        </>
      )}
      {step === 'details' && (
        <OnboardingForm client={member} uid={uid} initialName={name} assisted mode="complete" onSubmitted={finish} />
      )}
      {step === 'done' && (
        <Card style={{ backgroundColor: colors.greenSoft }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: colors.ink }}>{t('Details saved')}</Text>
          <Body>{t('{name} now has a complete record.', { name: name ?? t('The client') })}</Body>
          <Button label={t('Back to my list')} onPress={() => router.replace('/officer')} />
        </Card>
      )}
    </ScrollScreen>
  );
}
