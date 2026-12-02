import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, Text, View } from 'react-native';

import { PinDots, PinPad } from '@/components/pin-pad';
import { Avatar, Mark, Screen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { confirmAction } from '@/lib/confirm';
import { useLock } from '@/lib/lock';
import { colors } from '@/theme';
import { useT } from '@/lib/i18n';

export default function Unlock() {
  const { profile } = useAuth();
  const t = useT();
  const { unlockWithPin, unlockWithBiometrics, biometricAvailable, forgetPinAndSignOut } = useLock();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  const asked = useRef(false);
  const checking = useRef(false);

  // Opening goes in order: greeting, then the PIN pad, then (once all of it is on screen) the fingerprint prompt.
  const step = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const anim = Animated.stagger(140, step.map((v) => Animated.timing(v, {
      toValue: 1, duration: 480, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web',
    })));
    const id = setTimeout(() => anim.start(() => setShown(true)), 260);
    return () => { clearTimeout(id); anim.stop(); };
  }, [step]);
  const rise = (v: Animated.Value) => ({ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] });

  // Offer fingerprint or face once, after the screen has settled, unless they have started typing their PIN.
  useEffect(() => {
    if (!shown || !biometricAvailable || asked.current) return;
    const id = setTimeout(() => {
      if (asked.current) return;
      asked.current = true;
      unlockWithBiometrics();
    }, 500);
    return () => clearTimeout(id);
  }, [shown, biometricAvailable, unlockWithBiometrics]);

  useEffect(() => {
    if (pin.length !== 4 || checking.current) return;
    checking.current = true;
    unlockWithPin(pin).then(({ ok, left }) => {
      checking.current = false;
      if (ok) return;
      setPin('');
      setError(left > 0 ? (left === 1 ? t('Wrong PIN. 1 try left.') : t('Wrong PIN. {n} tries left.', { n: left })) : t('Too many tries. Sign in again with your phone number.'));
    });
  }, [pin, unlockWithPin, t]);

  // A tap always starts a fresh fingerprint prompt (it cancels one that opened without showing),
  // and says so if it did not work, so the member is never left wondering.
  async function tapFingerprint() {
    asked.current = true;
    setError(null);
    const ok = await unlockWithBiometrics();
    if (!ok) setError(t('Fingerprint did not work. Try again or enter your PIN.'));
  }

  function forgot() {
    confirmAction(t('Forgot your PIN?'), t('You will sign in again with an SMS code and choose a new PIN.'), t('Continue'), forgetPinAndSignOut);
  }

  const first = profile?.full_name?.split(' ')[0];

  return (
    <Screen dark>
      <StatusBar style="light" />
      <Animated.View style={[{ alignItems: 'center', gap: 12, marginTop: 40 }, rise(step[0])]}>
        {profile?.full_name ? <Avatar name={profile.full_name} size={64} /> : <Mark size={64} />}
        <Text style={{ color: '#fff', fontSize: 22, fontWeight: '800' }}>{first ? `Karibu tena, ${first}` : 'Karibu tena'}</Text>
      </Animated.View>
      <Animated.View style={[{ alignItems: 'center', gap: 12 }, rise(step[1])]}>
        <Text style={{ color: 'rgba(255,255,255,0.75)', textAlign: 'center' }}>{biometricAvailable ? t('Touch the fingerprint sensor, or enter your PIN') : t('Enter your PIN')}</Text>
        {biometricAvailable && (
          <Pressable onPress={tapFingerprint} accessibilityRole="button" accessibilityLabel={t('Unlock with fingerprint')}
            style={({ pressed }) => [{ marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 22, paddingVertical: 14,
              borderRadius: 999, backgroundColor: colors.yellow }, pressed && { transform: [{ scale: 0.96 }] }]}>
            <Ionicons name="finger-print" size={22} color={colors.greenDeep} />
            <Text style={{ color: colors.greenDeep, fontWeight: '800', fontSize: 16 }}>{t('Unlock with fingerprint')}</Text>
          </Pressable>
        )}
      </Animated.View>
      <PinDots value={pin} error={!!error} />
      <Text style={{ color: colors.yellow, textAlign: 'center', minHeight: 22 }}>{error ?? ''}</Text>
      <Animated.View style={[{ flex: 1, justifyContent: 'flex-end', gap: 16, paddingBottom: 12 }, rise(step[2])]}>
        <PinPad value={pin} onChange={(v) => { asked.current = true; setError(null); setPin(v); }} onBiometric={biometricAvailable ? tapFingerprint : undefined} />
        <Pressable onPress={forgot} hitSlop={10}>
          <Text style={{ color: 'rgba(255,255,255,0.8)', textAlign: 'center', fontWeight: '600' }}>{t('Forgot PIN?')}</Text>
        </Pressable>
      </Animated.View>
    </Screen>
  );
}
