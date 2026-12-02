// The admin's finishing details: figures in an editorial serif sized to fit their tile (never cut off with
// "…"), fine brass hairlines instead of heavy fills, and one calm quick-action style.
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, Text, View, type TextStyle } from 'react-native';

import { colors, fonts } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

/** Brass for hairlines and small accents; saffron stays for the things you act on. */
export const BRASS = 'rgba(210,178,124,0.55)';
export const BRASS_SOFT = 'rgba(210,178,124,0.22)';

/** A size that keeps the whole figure on one line in a half-width tile on a phone. */
export function fitSize(text: string, base = 28) {
  const n = text.length;
  if (n <= 8) return base;
  if (n <= 11) return Math.round(base * 0.82);
  if (n <= 14) return Math.round(base * 0.68);
  return Math.round(base * 0.58);
}

/** A money or count figure in the serif face, sized to fit. */
export function Figure({ value, size = 28, color, style }: { value: string; size?: number; color?: string; style?: TextStyle }) {
  const fs = fitSize(value, size);
  return (
    <Text style={[{ fontFamily: fonts.figure, fontSize: fs, lineHeight: Math.round(fs * 1.15), color: color ?? colors.ink,
      letterSpacing: -0.4, fontVariant: ['lining-nums', 'tabular-nums'] }, style]}>{value}</Text>
  );
}

/** A slim, outlined action for the top of a screen: present, but quieter than the work below it. */
export function QuickAction({ label, icon, onPress }: { label: string; icon: IconName; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 46, borderRadius: 14,
        borderWidth: 1, borderColor: BRASS, backgroundColor: colors.card }, pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] }]}>
      <Ionicons name={icon} size={18} color={colors.brass} />
      <Text style={{ color: colors.ink, fontWeight: '700', fontSize: 14.5, letterSpacing: 0.1 }}>{label}</Text>
    </Pressable>
  );
}

/** A thin rule with breathing room, for separating groups inside a card. */
export function Hairline() {
  return <View style={{ height: 1, backgroundColor: colors.line, marginVertical: 4 }} />;
}
