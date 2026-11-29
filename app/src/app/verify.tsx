import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Body, Button, ErrorText, Field, Screen, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { formatKenyanPhone } from '@/lib/phone';

export default function Verify() {
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const { verifyCode, sendCode } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resent, setResent] = useState(false);

  async function submit() {
    if (!/^\d{6}$/.test(code)) return setError('Enter the 6-digit code.');
    setError(null);
    setLoading(true);
    const err = await verifyCode(phone, code);
    setLoading(false);
    // On success the auth listener switches the app to the signed-in screens.
    if (err) setError(err);
  }

  async function resend() {
    const err = await sendCode(phone);
    if (err) setError(err);
    else setResent(true);
  }

  return (
    <Screen>
      <Title>Enter the code</Title>
      <Body muted>Sent to {formatKenyanPhone(phone)}.</Body>
      <Field
        label="6-digit code"
        value={code}
        onChangeText={setCode}
        keyboardType="number-pad"
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        maxLength={6}
      />
      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Verify" onPress={submit} loading={loading} />
      <Button label={resent ? 'Code sent again' : 'Resend code'} onPress={resend} variant="ghost" disabled={resent} />
    </Screen>
  );
}
