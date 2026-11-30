import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Summary } from '@/lib/financing';
import { formatDate, formatKsh } from '@/lib/money';
import { colors, fonts, radius } from '@/theme';

import { Button, ProgressBar } from './ui';

export function BalanceCard({ summary, memberNo, onPay }: { summary: Summary; memberNo: string | null; onPay: () => void }) {
  const [hidden, setHidden] = useState(false);
  const show = (m: number) => (hidden ? 'KSh ••••' : formatKsh(m));
  const progress = summary.totalMinor ? summary.paidMinor / summary.totalMinor : 0;

  return (
    <LinearGradient colors={[colors.green, colors.greenDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
      <View style={styles.top}>
        <Text style={styles.label}>You owe Pesara</Text>
        <Pressable onPress={() => setHidden(!hidden)} hitSlop={12} accessibilityLabel={hidden ? 'Show amounts' : 'Hide amounts'}>
          <Ionicons name={hidden ? 'eye-off-outline' : 'eye-outline'} size={20} color="rgba(255,255,255,0.8)" />
        </Pressable>
      </View>
      <Text style={styles.amount}>{show(summary.owedMinor)}</Text>
      {summary.totalMinor > 0 && (
        <View style={{ gap: 6 }}>
          <ProgressBar value={progress} light />
          <Text style={styles.small}>{show(summary.paidMinor)} paid of {show(summary.totalMinor)}</Text>
        </View>
      )}
      {summary.next ? (
        <View style={styles.next}>
          <View style={{ flex: 1 }}>
            <Text style={styles.small}>{summary.next.overdue ? 'Overdue since' : 'Next payment'} {formatDate(summary.next.dueDate)}</Text>
            <Text style={styles.nextAmount}>{show(summary.next.amountMinor)}</Text>
          </View>
          <View style={{ width: 120 }}>
            <Button label="Pay now" variant="accent" onPress={onPay} />
          </View>
        </View>
      ) : (
        <Text style={styles.small}>Nothing due. You are all paid up.</Text>
      )}
      {memberNo && <Text style={styles.memberNo}>Member {memberNo}</Text>}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, padding: 22, gap: 14 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { color: 'rgba(255,255,255,0.8)', fontSize: 14, fontWeight: '600' },
  amount: { color: '#fff', fontSize: 44, lineHeight: 50, fontFamily: fonts.serif, letterSpacing: -0.8 },
  small: { color: 'rgba(255,255,255,0.75)', fontSize: 13 },
  next: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: radius.md, padding: 12 },
  nextAmount: { color: '#fff', fontSize: 22, fontFamily: fonts.serif, marginTop: 2 },
  memberNo: { color: 'rgba(210,178,124,0.9)', fontSize: 14, fontFamily: fonts.serifItalic },
});
