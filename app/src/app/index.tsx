import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';

import { PhoneField } from '@/components/phone-field';
import { Body, Button, Mark, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useLang } from '@/lib/i18n';
import { clearLastPhone, getLastPhone } from '@/lib/last-phone';
import { colors } from '@/theme';

// One screen to start: the brand, then the phone number right away. On a phone that has signed in
// before, the number is already filled in, so it is one tap to get a code.
export default function Welcome() {
  const { lang, setLang, t } = useLang();
  const { sendCode } = useAuth();
  const [digits, setDigits] = useState('');
  const [known, setKnown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    getLastPhone().then((p) => { if (p && /^254\d{9}$/.test(p)) { setDigits(p.slice(3)); setKnown(true); } });
  }, []);

  const valid = /^[17]\d{8}$/.test(digits);

  async function go() {
    if (!valid) return setError(t('Enter a Safaricom, Airtel or Telkom number, e.g. 0712 345 678.'));
    setError(null);
    setLoading(true);
    const phone = `254${digits}`;
    const err = await sendCode(phone);
    setLoading(false);
    if (err) return setError(t(err));
    router.push({ pathname: '/verify', params: { phone } });
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.greenDeep }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24, paddingTop: 56, gap: 18, maxWidth: 520, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Mark size={40} />
            <Text style={{ color: '#D2B27C', fontWeight: '600', letterSpacing: 5, fontSize: 13 }}>PESARA</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {(['en', 'sw'] as const).map((l) => (
              <Pressable key={l} accessibilityRole="button" accessibilityState={{ selected: lang === l }} onPress={() => setLang(l)}
                style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: lang === l ? colors.yellow : 'rgba(255,255,255,0.12)' }}>
                <Text style={{ color: lang === l ? '#0B1714' : '#fff', fontWeight: '700', fontSize: 13 }}>{l === 'en' ? 'EN' : 'SW'}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={{ flex: 1, justifyContent: 'center', gap: 12, minHeight: 180 }}>
          <Title light>{t('Stock for your shop. A fixed price. No interest.')}</Title>
          <Body light>{t('Pesara buys the stock you need and sells it to you at a price fixed on day one. Pay weekly over M-Pesa.')}</Body>
        </View>

        <View style={{ gap: 12 }}>
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 17 }}>{known ? t('Welcome back') : t('Your phone number')}</Text>
          <PhoneField dark digits={digits} onChange={(d) => { setError(null); setDigits(d); }} onSubmit={go} autoFocus={!known && Platform.OS === 'web'} />
          {error && <Text style={{ color: colors.yellow }}>{error}</Text>}
          <Button label={t('Continue')} variant="accent" onPress={go} loading={loading} disabled={!valid} />
          {known ? (
            <Pressable onPress={() => { clearLastPhone(); setKnown(false); setDigits(''); }} hitSlop={8}>
              <Text style={{ color: 'rgba(255,255,255,0.8)', textAlign: 'center', fontWeight: '600' }}>{t('Use another number')}</Text>
            </Pressable>
          ) : (
            <Text style={{ color: 'rgba(255,255,255,0.6)', textAlign: 'center', fontSize: 13 }}>
              {t('We will send a 6-digit code by SMS. New to Pesara? A field officer registers you first.')}
            </Text>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
