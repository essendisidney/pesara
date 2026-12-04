import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Image, Linking, Platform, Pressable, Text, View } from 'react-native';

import { H, Hero } from '@/components/premium';
import { SafetyCard } from '@/components/safety-card';
import { Body, Button, Card, Heading, ScrollScreen } from '@/components/ui';
import { usePayTo } from '@/lib/pay-to';
import { colors, fonts } from '@/theme';
import { useT } from '@/lib/i18n';

function copy(text: string) {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) return navigator.clipboard.writeText(text);
  return Promise.resolve();
}

// How to pay Pesara, with the printable sign. Same numbers as payment_settings.
export default function Pay() {
  const t = useT();
  const pay = usePayTo();
  const [copied, setCopied] = useState<string | null>(null);

  // Both numbers on one green card, each big with its own Copy button.
  const line = (label: string, value: string, spaced?: string) => (
    <View style={{ gap: 4 }}>
      <Text style={{ color: H.soft, fontSize: 14 }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <Text style={{ fontFamily: fonts.figure, fontSize: 40, color: H.cream, letterSpacing: 1, fontVariant: ['lining-nums'] }} selectable>{spaced ?? value}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Copy {what}', { what: label })} hitSlop={8}
          onPress={async () => { await copy(value); setCopied(value); setTimeout(() => setCopied(null), 1800); }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: H.gold, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10 }}>
          <Ionicons name={copied === value ? 'checkmark' : 'copy-outline'} size={18} color={H.bg} />
          <Text style={{ color: H.bg, fontWeight: '800' }}>{copied === value ? t('Copied') : t('Copy')}</Text>
        </Pressable>
      </View>
    </View>
  );
  const step = (n: number, text: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }}>
      <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.green, fontWeight: '800' }}>{n}</Text>
      </View>
      <Text style={{ flex: 1, fontSize: 15.5, color: colors.ink, lineHeight: 21 }}>{text}</Text>
    </View>
  );

  const waText = t('Pay Pesara: M-Pesa Paybill {p}, Account {a}. The name shows {n}. Keep the M-Pesa message as your receipt.', { p: pay.paybill, a: pay.account, n: pay.name });

  return (
    <ScrollScreen title={t('How to pay')}
      top={<View style={{ gap: 14 }}>
        {line(t('M-Pesa Paybill (business number)'), pay.paybill, pay.paybill.replace(/^(\d{3})(\d+)$/, '$1 $2'))}
        <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.12)' }} />
        {line(t('Account number'), pay.account)}
        <Text style={{ color: H.soft, fontSize: 14, lineHeight: 20 }}>{t('The name shows {name}. Check it before you enter your PIN.', { name: pay.name })}</Text>
      </View>}>
      <SafetyCard />

      <Card style={{ gap: 6 }}>
        <Heading>{t('On M-Pesa')}</Heading>
        {step(1, t('1. Lipa na M-Pesa, then Pay Bill').replace(/^1\. /, ''))}
        {step(2, t('2. Business number {p}, account number {a}', { p: pay.paybill, a: pay.account }).replace(/^2\. /, ''))}
        {step(3, t('3. Amount, then PIN. Keep the M-Pesa message as your receipt.').replace(/^3\. /, ''))}
      </Card>
      <Card style={{ gap: 4, backgroundColor: colors.greenSoft }}>
        <Text style={{ fontWeight: '800', color: colors.ink }}>{t('Free from a KCB account')}</Text>
        <Body>{t('KCB App or *522#, or Vooma App or *844#. Use account number {a}.', { a: pay.account })}</Body>
      </Card>

      <Heading>{t('The Pesara payment sign')}</Heading>
      <Body muted>{t('Print it for the duka, or send it to clients on WhatsApp.')}</Body>
      {Platform.OS === 'web' && (
        <Image source={{ uri: '/pesara-pay-sign.png' }} accessibilityLabel={t('Pesara payment sign')}
          style={{ width: '100%', aspectRatio: 794 / 1123, borderRadius: 12, backgroundColor: colors.card }} resizeMode="contain" />
      )}
      <Button label={t('Download the sign (picture)')} icon="image-outline" onPress={() => Linking.openURL('/pesara-pay-sign.png')} />
      <Button label={t('Download the sign (A4 PDF to print)')} variant="ghost" icon="print-outline" onPress={() => Linking.openURL('/pesara-pay-sign.pdf')} />
      <Button label={t('Send on WhatsApp')} variant="ghost" icon="logo-whatsapp" onPress={() => Linking.openURL(`https://wa.me/?text=${encodeURIComponent(waText)}`)} />
    </ScrollScreen>
  );
}
