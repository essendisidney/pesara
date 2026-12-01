import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Pressable, Text, View } from 'react-native';

import { Body, Button, Mark, Screen, Title } from '@/components/ui';
import { useLang } from '@/lib/i18n';
import { colors } from '@/theme';

export default function Welcome() {
  const { lang, setLang, t } = useLang();
  return (
    <Screen dark>
      <StatusBar style="light" />
      <View style={{ flex: 1, justifyContent: 'center', gap: 18 }}>
        <Mark size={84} />
        <Text style={{ color: '#D2B27C', fontWeight: '600', letterSpacing: 5, fontSize: 13 }}>PESARA</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(['en', 'sw'] as const).map((l) => (
            <Pressable key={l} accessibilityRole="button" accessibilityState={{ selected: lang === l }} onPress={() => setLang(l)}
              style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: lang === l ? colors.yellow : 'rgba(255,255,255,0.12)' }}>
              <Text style={{ color: lang === l ? '#0B1714' : '#fff', fontWeight: '700' }}>{l === 'en' ? 'English' : 'Kiswahili'}</Text>
            </Pressable>
          ))}
        </View>
        <Title light>{t('Stock for your shop. A fixed price. No interest.')}</Title>
        <Body light>{t('Pesara buys the stock you need and sells it to you at a price fixed on day one. Pay weekly over M-Pesa.')}</Body>
      </View>
      <Button label={t('Sign in')} variant="accent" onPress={() => router.push('/sign-in')} />
      <Text style={{ color: 'rgba(255,255,255,0.6)', textAlign: 'center', fontSize: 13, marginTop: 4 }}>
        {t('Pesara is by invitation. A Pesara field officer registers you first, then you sign in here.')}
      </Text>
    </Screen>
  );
}
