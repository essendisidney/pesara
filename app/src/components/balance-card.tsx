import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Summary } from '@/lib/financing';
import { formatDate, formatKsh } from '@/lib/money';
import { colors, fonts, radius } from '@/theme';

import { Button, ProgressBar } from './ui';
import { useT } from '@/lib/i18n';

export function BalanceCard({ summary, memberNo, onPay }: { summary: Summary; memberNo: string | null; onPay: () => void }) {
  const t = useT();
  const [hidden, setHidden] = useState(false);
  const show = (m: number) => (hidden ? 'KSh ••••' : formatKsh(m));
  const progress = summary.totalMinor ? summary.paidMinor / summary.totalMinor : 0;

  return (
    <LinearGradient colors={['#11504A', '#0C3D38', '#072B27']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
      {/* The saffron ring from the Pesara P, drifting off the corner. */}
      <View pointerEvents="none" style={styles.ring} />
      <View pointerEvents="none" style={styles.ringSmall} />
      <View style={styles.top}>
        <Text style={styles.label}>{t('You owe Pesara')}</Text>
        <Pressable onPress={() => setHidden(!hidden)} hitSlop={12} accessibilityLabel={hidden ? t('Show amounts') : t('Hide amounts')}>
          <Ionicons name={hidden ? 'eye-off-outline' : 'eye-outline'} size={20} color="rgba(255,255,255,0.8)" />
        </Pressable>
      </View>
      <Text style={styles.amount}>{show(summary.owedMinor)}</Text>
      {summary.totalMinor > 0 && (
        <View style={{ gap: 6 }}>
          <ProgressBar value={progress} light />
          <Text style={styles.small}>{t('{paid} paid of {total}', { paid: show(summary.paidMinor), total: show(summary.totalMinor) })}</Text>
        </View>
      )}
      {summary.next ? (
        <View style={styles.next}>
          <View style={{ flex: 1 }}>
            <Text style={styles.small}>{summary.next.overdue ? t('Overdue since {date}', { date: formatDate(summary.next.dueDate) }) : t('Next payment {date}', { date: formatDate(summary.next.dueDate) })}</Text>
            <Text style={styles.nextAmount}>{show(summary.next.amountMinor)}</Text>
          </View>
          <View style={{ width: 120 }}>
            <Button label={t('Pay now')} variant="accent" onPress={onPay} />
          </View>
        </View>
      ) : (
        <Text style={styles.small}>{t('Nothing due. You are all paid up.')}</Text>
      )}
      {memberNo && <Text style={styles.memberNo}>{t('Member {no}', { no: memberNo })}</Text>}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, padding: 22, gap: 14, overflow: 'hidden' },
  ring: { position: 'absolute', right: -70, top: -70, width: 190, height: 190, borderRadius: 95, borderWidth: 1, borderColor: 'rgba(210,178,124,0.38)' },
  ringSmall: { position: 'absolute', right: 38, top: 92, width: 34, height: 34, borderRadius: 17, borderWidth: 6, borderColor: 'rgba(200,241,105,0.22)' },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { color: 'rgba(255,255,255,0.72)', fontSize: 13, fontWeight: '600', letterSpacing: 0.2 },
  amount: { color: '#fff', fontSize: 46, lineHeight: 52, fontFamily: fonts.figure, letterSpacing: -0.8, fontVariant: ['lining-nums', 'tabular-nums'] },
  small: { color: 'rgba(255,255,255,0.72)', fontSize: 13 },
  next: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: 'rgba(255,255,255,0.09)', borderRadius: 20, padding: 14,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  nextAmount: { color: '#fff', fontSize: 22, fontFamily: fonts.display, marginTop: 2, letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  memberNo: { color: 'rgba(255,214,140,0.85)', fontSize: 13, fontFamily: fonts.displayMedium, letterSpacing: 0.4 },
});
