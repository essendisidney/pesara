// After the SMS code: choose a PIN, confirm it, then (where the phone supports it) turn on fingerprint
// unlock in one tap. The same three steps as any banking app, with no detour through Settings.
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { PinDots, PinPad } from '@/components/pin-pad';
import { Body, Screen, Title } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { useLock } from '@/lib/lock';
import { isValidPin } from '@/lib/pin';
import { colors, fonts } from '@/theme';

export default function CreatePin() {
  const { createPin, canEnableFingerprint, enableFingerprint } = useLock();
  const t = useT();
  const [first, setFirst] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<'pin' | 'bio'>('pin');
  const [busy, setBusy] = useState(false);
  const [bioMsg, setBioMsg] = useState<string | null>(null);

  useEffect(() => {
    if (pin.length !== 4) return;
    if (first == null) {
      if (!isValidPin(pin)) {
        setError(t('Choose a PIN that is harder to guess. Avoid 1234 or 1111.'));
        setPin('');
        return;
      }
      // A short pause so the fourth dot shows before the screen asks again.
      const id = setTimeout(() => { setFirst(pin); setPin(''); setError(null); }, 180);
      return () => clearTimeout(id);
    }
    if (pin === first) {
      if (canEnableFingerprint) { setStep('bio'); return; }
      const id = setTimeout(() => { createPin(first); }, 250);
      return () => clearTimeout(id);
    }
    setError(t('The PINs did not match. Start again.'));
    setFirst(null);
    setPin('');
  }, [pin, first, createPin, t, canEnableFingerprint]);

  async function turnOnFingerprint() {
    setBusy(true); setBioMsg(null);
    const ok = await enableFingerprint();
    setBusy(false);
    if (ok) await createPin(first!);
    else setBioMsg(t('Fingerprint was not set up. You can try again, or turn it on later in Profile.'));
  }

  if (step === 'bio') {
    return (
      <Screen dark>
        <StatusBar style="light" />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 12 }}>
          <View style={{ width: 96, height: 96, borderRadius: 48, borderWidth: 1, borderColor: 'rgba(210,178,124,0.55)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="finger-print" size={52} color={colors.yellow} />
          </View>
          <Text style={{ color: '#fff', fontFamily: fonts.figure, fontSize: 27, textAlign: 'center' }}>{t('PIN set. One more thing')}</Text>
          <Body light>{t('Open Pesara with your fingerprint or face next time, instead of typing your PIN. Your PIN still works.')}</Body>
          {bioMsg && <Text style={{ color: colors.yellow, textAlign: 'center' }}>{bioMsg}</Text>}
        </View>
        <View style={{ gap: 10, paddingBottom: 18 }}>
          <Pressable accessibilityRole="button" onPress={turnOnFingerprint} disabled={busy}
            style={({ pressed }) => [{ height: 56, borderRadius: 18, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 }, (pressed || busy) && { opacity: 0.85 }]}>
            <Ionicons name="finger-print" size={20} color="#0C3D38" />
            <Text style={{ color: '#0C3D38', fontWeight: '800', fontSize: 16 }}>{busy ? t('Waiting for your phone…') : t('Use fingerprint')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => createPin(first!)} hitSlop={8} style={{ height: 48, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: 'rgba(255,255,255,0.8)', fontWeight: '700', fontSize: 15 }}>{t('Not now')}</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  const matched = first != null && pin.length === 4 && pin === first;
  return (
    <Screen dark>
      <StatusBar style="light" />
      <View style={{ alignItems: 'center', gap: 8, marginTop: 40 }}>
        <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 13, fontWeight: '600' }}>{first == null ? t('Step 1 of 2') : t('Step 2 of 2')}</Text>
        <Title light>{first == null ? t('Create your PIN') : t('Confirm your PIN')}</Title>
        <Body light>{first == null ? t('You will use these 4 digits to open Pesara.') : t('Enter the same 4 digits again.')}</Body>
      </View>
      <PinDots value={pin} error={!!error} done={matched} />
      <Text style={{ color: colors.yellow, textAlign: 'center', minHeight: 22 }}>{error ?? ''}</Text>
      <View style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: 12 }}>
        <PinPad value={pin} onChange={(v) => { setError(null); setPin(v); }} />
      </View>
    </Screen>
  );
}
