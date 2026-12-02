// "How do I know this is really Pesara?" Four plain checks a member can make herself, and one tap to
// tell Pesara when something feels wrong.
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { BRASS } from '@/components/lux';
import { Card } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { usePayTo } from '@/lib/pay-to';
import { colors, fonts } from '@/theme';

export function SafetyCard() {
  const t = useT();
  const pay = usePayTo();
  const checks = [
    t('Pay only to Paybill {p}, account {a}. M-Pesa shows {n} before you enter your PIN.', { p: pay.paybill, a: pay.account, n: pay.name }),
    t('Pesara staff never ask you to send money to their own phone, and never ask for your PIN.'),
    t('Your price is fixed in your signed agreement. Nobody can ask you for more.'),
    t('Every payment you make shows here in Activity, and you get an SMS receipt.'),
  ];
  return (
    <Card style={{ borderWidth: 1, borderColor: BRASS }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Ionicons name="shield-checkmark-outline" size={20} color={colors.brass} />
        <Text style={{ flex: 1, fontFamily: fonts.display, fontSize: 16, color: colors.ink }}>{t('Is it really Pesara?')}</Text>
      </View>
      {checks.map((c) => (
        <View key={c} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
          <Ionicons name="checkmark-circle" size={17} color={colors.good} style={{ marginTop: 1 }} />
          <Text style={{ flex: 1, color: colors.ink, fontSize: 14, lineHeight: 20 }}>{c}</Text>
        </View>
      ))}
      <Pressable accessibilityRole="button" onPress={() => router.push('/help')} hitSlop={8}
        style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 4 }, pressed && { opacity: 0.7 }]}>
        <Text style={{ color: colors.green, fontWeight: '700', fontSize: 14 }}>{t('Something feels wrong? Tell Pesara')}</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.green} />
      </Pressable>
    </Card>
  );
}
