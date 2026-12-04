import { Ionicons } from '@expo/vector-icons';
import { Linking, Pressable, Text, View } from 'react-native';

import { ComplaintsPanel } from '@/components/complaints';
import { ScrollScreen } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { SUPPORT_PHONE_LABEL, supportTel, supportWhatsApp } from '@/lib/support';

// Help: call or WhatsApp Pesara first; or report the problem with picture tiles and we call back.
export default function Help() {
  const t = useT();
  const tile = (icon: React.ComponentProps<typeof Ionicons>['name'], title: string, url: string) => (
    <Pressable onPress={() => Linking.openURL(url)} accessibilityRole="button"
      style={({ pressed }) => ({ flex: 1, gap: 6, padding: 14, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', opacity: pressed ? 0.8 : 1 })}>
      <Ionicons name={icon} size={22} color="#C8F169" />
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>{title}</Text>
      <Text style={{ color: '#C9D6D2', fontSize: 12.5 }}>{SUPPORT_PHONE_LABEL}</Text>
    </Pressable>
  );
  return (
    <ScrollScreen title={t('Help')} top={
      <View style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {tile('call-outline', t('Call Pesara'), supportTel)}
          {tile('logo-whatsapp', t('WhatsApp Pesara'), supportWhatsApp)}
        </View>
        <Text style={{ color: '#C9D6D2', fontSize: 13 }}>{t('Or tell us the problem below. We will call you back.')}</Text>
      </View>
    }>
      <ComplaintsPanel mode="member" />
    </ScrollScreen>
  );
}
