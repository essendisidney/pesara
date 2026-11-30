import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { PinDots, PinPad } from '@/components/pin-pad';
import { Avatar, Mark, Screen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { confirmAction } from '@/lib/confirm';
import { useLock } from '@/lib/lock';
import { colors } from '@/theme';

export default function Unlock() {
  const { profile } = useAuth();
  const { unlockWithPin, unlockWithBiometrics, biometricAvailable, forgetPinAndSignOut } = useLock();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  const asked = useRef(false);
  const checking = useRef(false);

  // Offer fingerprint or face once, straight away, when the phone supports it.
  useEffect(() => {
    if (biometricAvailable && !asked.current) {
      asked.current = true;
      unlockWithBiometrics();
    }
  }, [biometricAvailable, unlockWithBiometrics]);

  useEffect(() => {
    if (pin.length !== 4 || checking.current) return;
    checking.current = true;
    unlockWithPin(pin).then(({ ok, left }) => {
      checking.current = false;
      if (ok) return;
      setPin('');
      setError(left > 0 ? `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many tries. Sign in again with your phone number.');
    });
  }, [pin, unlockWithPin]);

  function forgot() {
    confirmAction('Forgot your PIN?', 'You will sign in again with an SMS code and choose a new PIN.', 'Continue', forgetPinAndSignOut);
  }

  const first = profile?.full_name?.split(' ')[0];

  return (
    <Screen dark>
      <StatusBar style="light" />
      <View style={{ alignItems: 'center', gap: 12, marginTop: 40 }}>
        {profile?.full_name ? <Avatar name={profile.full_name} size={64} /> : <Mark size={64} />}
        <Text style={{ color: '#fff', fontSize: 22, fontWeight: '800' }}>{first ? `Karibu tena, ${first}` : 'Karibu tena'}</Text>
        <Text style={{ color: 'rgba(255,255,255,0.75)' }}>{biometricAvailable ? 'Touch the fingerprint sensor, or enter your PIN' : 'Enter your PIN'}</Text>
        {biometricAvailable && (
          <Pressable onPress={() => unlockWithBiometrics()} accessibilityRole="button" accessibilityLabel="Unlock with fingerprint"
            style={({ pressed }) => [{ marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 22, paddingVertical: 14,
              borderRadius: 999, backgroundColor: colors.yellow }, pressed && { transform: [{ scale: 0.96 }] }]}>
            <Ionicons name="finger-print" size={22} color={colors.greenDeep} />
            <Text style={{ color: colors.greenDeep, fontWeight: '800', fontSize: 16 }}>Unlock with fingerprint</Text>
          </Pressable>
        )}
      </View>
      <PinDots value={pin} error={!!error} />
      <Text style={{ color: colors.yellow, textAlign: 'center', minHeight: 22 }}>{error ?? ''}</Text>
      <View style={{ flex: 1, justifyContent: 'flex-end', gap: 16, paddingBottom: 12 }}>
        <PinPad value={pin} onChange={(v) => { setError(null); setPin(v); }} onBiometric={biometricAvailable ? unlockWithBiometrics : undefined} />
        <Pressable onPress={forgot} hitSlop={10}>
          <Text style={{ color: 'rgba(255,255,255,0.8)', textAlign: 'center', fontWeight: '600' }}>Forgot PIN?</Text>
        </Pressable>
      </View>
    </Screen>
  );
}
