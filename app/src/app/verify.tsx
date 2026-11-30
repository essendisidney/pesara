import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Body, Button, ErrorText, Field, ScrollScreen, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { formatKenyanPhone } from '@/lib/phone';

export default function Verify() {
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const { verifyCode, sendCode } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resent, setResent] = useState(false);

  async function submit(value = code) {
    if (!/^\d{6}$/.test(value)) return setError('Enter the 6-digit code.');
    setError(null);
    setLoading(true);
    const err = await verifyCode(phone, value);
    setLoading(false);
    // On success the app moves on to choosing a PIN.
    if (err) setError(err);
  }

  async function resend() {
    const err = await sendCode(phone);
    if (err) setError(err);
    else setResent(true);
  }

  return (
    <ScrollScreen>
      <View style={{ gap: 8, marginBottom: 8 }}>
        <Title>Enter the code</Title>
        <Body muted>We sent it to {formatKenyanPhone(phone)}.</Body>
      </View>
      <Field
        label="6-digit code"
        value={code}
        onChangeText={(v) => {
          setCode(v);
          if (v.length === 6) submit(v);
        }}
        keyboardType="number-pad"
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        maxLength={6}
        autoFocus
      />
      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Verify" onPress={() => submit()} loading={loading} />
      <Button label={resent ? 'Code sent again' : 'Resend code'} onPress={resend} variant="ghost" disabled={resent} />
    </ScrollScreen>
  );
}
