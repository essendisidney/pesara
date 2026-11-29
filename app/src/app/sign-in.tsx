import { router } from 'expo-router';
import { useState } from 'react';

import { Body, Button, ErrorText, Field, Screen, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { normalizeKenyanPhone } from '@/lib/phone';

export default function SignIn() {
  const { sendCode } = useAuth();
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    const phone = normalizeKenyanPhone(input);
    if (!phone) return setError('Enter a Safaricom, Airtel or Telkom number, e.g. 0712 345 678.');
    setError(null);
    setLoading(true);
    const err = await sendCode(phone);
    setLoading(false);
    if (err) return setError(err);
    router.push({ pathname: '/verify', params: { phone } });
  }

  return (
    <Screen>
      <Title>Your phone number</Title>
      <Body muted>We will send you a 6-digit code by SMS.</Body>
      <Field
        label="Phone number"
        value={input}
        onChangeText={setInput}
        keyboardType="phone-pad"
        autoComplete="tel"
        placeholder="0712 345 678"
        maxLength={16}
      />
      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Send code" onPress={submit} loading={loading} />
    </Screen>
  );
}
