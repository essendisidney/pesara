// Shows what is saved on the phone waiting for signal, and anything the server refused.
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useT } from '@/lib/i18n';
import { flushOutbox, removeFromOutbox, useOutbox } from '@/lib/outbox';
import { confirmAction } from '@/lib/confirm';
import { colors } from '@/theme';

export function OutboxBanner() {
  const t = useT();
  const jobs = useOutbox();
  const [busy, setBusy] = useState(false);
  if (jobs.length === 0) return null;
  const waiting = jobs.filter((j) => !j.error);
  const failed = jobs.filter((j) => j.error);
  return (
    <View style={{ gap: 8, padding: 14, borderRadius: 18, backgroundColor: failed.length ? colors.dangerSoft : colors.yellowSoft }}>
      {waiting.length > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Ionicons name="cloud-offline-outline" size={22} color={colors.warnText} />
          <Text style={{ flex: 1, color: colors.ink, fontWeight: '700' }}>
            {waiting.length === 1 ? t('1 item saved on this phone, waiting for signal') : t('{n} items saved on this phone, waiting for signal', { n: waiting.length })}
          </Text>
          <Pressable onPress={async () => { setBusy(true); await flushOutbox(); setBusy(false); }} hitSlop={8} accessibilityRole="button">
            <Text style={{ color: colors.green, fontWeight: '800' }}>{busy ? t('Sending…') : t('Send now')}</Text>
          </Pressable>
        </View>
      )}
      {failed.map((j) => (
        <View key={j.id} style={{ gap: 4 }}>
          <Text style={{ color: colors.danger, fontWeight: '700' }}>{t('Not sent: {what}', { what: j.label })}</Text>
          <Text style={{ color: colors.ink }}>{t(j.error ?? '')}</Text>
          <Pressable hitSlop={8} accessibilityRole="button"
            onPress={() => confirmAction(t('Remove this?'), t('It was refused, so it is not in Pesara. Enter it again with the right details.'), t('Remove'), () => removeFromOutbox(j.id))}>
            <Text style={{ color: colors.green, fontWeight: '800' }}>{t('Remove and enter again')}</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}
