import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';

import { Body, Button, ErrorText, Field, ScrollScreen, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { normalizeKenyanPhone } from '@/lib/phone';
import { useT } from '@/lib/i18n';

export default function SignIn() {
  const { sendCode } = useAuth();
  const t = useT();
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    const phone = normalizeKenyanPhone(input);
    if (!phone) return setError(t('Enter a Safaricom, Airtel or Telkom number, e.g. 0712 345 678.'));
    setError(null);
    setLoading(true);
    const err = await sendCode(phone);
    setLoading(false);
    if (err) return setError(t(err));
    router.push({ pathname: '/verify', params: { phone } });
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollScreen>
        <View style={{ gap: 8, marginBottom: 8 }}>
          <Title>{t('Sign in')}</Title>
          <Body muted>{t('Enter your phone number. We will send a 6-digit code by SMS to confirm it is you.')}</Body>
        </View>
        <Field label={t('Phone number')} value={input} onChangeText={setInput} keyboardType="phone-pad" autoComplete="tel" placeholder="0712 345 678" maxLength={16} autoFocus />
        {error && <ErrorText>{error}</ErrorText>}
        <Button label={t('Send code')} onPress={submit} loading={loading} icon="chatbubble-ellipses-outline" />
      </ScrollScreen>
    </KeyboardAvoidingView>
  );
}
