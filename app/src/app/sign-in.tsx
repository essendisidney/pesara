import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';

import { Body, Button, ErrorText, Field, ScrollScreen, Title } from '@/components/ui';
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
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollScreen>
        <View style={{ gap: 8, marginBottom: 8 }}>
          <Title>Sign in</Title>
          <Body muted>Enter your phone number. We will send a 6-digit code by SMS to confirm it is you.</Body>
        </View>
        <Field label="Phone number" value={input} onChangeText={setInput} keyboardType="phone-pad" autoComplete="tel" placeholder="0712 345 678" maxLength={16} autoFocus />
        {error && <ErrorText>{error}</ErrorText>}
        <Button label="Send code" onPress={submit} loading={loading} icon="chatbubble-ellipses-outline" />
      </ScrollScreen>
    </KeyboardAvoidingView>
  );
}
