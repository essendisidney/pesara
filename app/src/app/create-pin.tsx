import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { PinDots, PinPad } from '@/components/pin-pad';
import { Body, Screen, Title } from '@/components/ui';
import { useLock } from '@/lib/lock';
import { isValidPin } from '@/lib/pin';
import { colors } from '@/theme';
import { useT } from '@/lib/i18n';

export default function CreatePin() {
  const { createPin } = useLock();
  const t = useT();
  const [first, setFirst] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (pin.length !== 4) return;
    if (first == null) {
      if (!isValidPin(pin)) {
        setError(t('Choose a PIN that is harder to guess. Avoid 1234 or 1111.'));
        setPin('');
        return;
      }
      setFirst(pin);
      setPin('');
      setError(null);
      return;
    }
    if (pin === first) {
      setPin('');
      createPin(first);
    } else {
      setError(t('The PINs did not match. Start again.'));
      setFirst(null);
      setPin('');
    }
  }, [pin, first, createPin, t]);

  return (
    <Screen dark>
      <StatusBar style="light" />
      <View style={{ alignItems: 'center', gap: 8, marginTop: 40 }}>
        <Title light>{first == null ? t('Create your PIN') : t('Confirm your PIN')}</Title>
        <Body light>{first == null ? t('You will use these 4 digits to open Pesara.') : t('Enter the same 4 digits again.')}</Body>
      </View>
      <PinDots value={pin} error={!!error} />
      <Text style={{ color: colors.yellow, textAlign: 'center', minHeight: 22 }}>{error ?? ''}</Text>
      <View style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: 12 }}>
        <PinPad value={pin} onChange={(v) => { setError(null); setPin(v); }} />
      </View>
    </Screen>
  );
}
