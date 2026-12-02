// The premium Home look: a deep emerald hero card with a brass edge and the Pesara gold ring in its corner,
// money in the display face with a small "KSh", soft white cards, gold main buttons, task rows with counts.
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { colors, fonts } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

// The hero stays dark emerald in both day and night themes.
export const H = { bg: '#0A322E', soft: '#9FC4B9', cream: '#F8F6EF', gold: '#FFB530', brass: 'rgba(176,141,87,0.55)', mint: '#9BE7BC' };

export const shillings = (minor: number) => Math.round(minor / 100).toLocaleString('en-KE');

export function Hero({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return (
    <View style={[s.hero, style]}>
      <View pointerEvents="none" style={s.ring} />
      <View pointerEvents="none" style={s.ring2} />
      {children}
    </View>
  );
}

export function Money({ minor, size = 40, color = H.cream, ksh = H.soft, weight = 'heavy' }: {
  minor: number; size?: number; color?: string; ksh?: string; weight?: 'heavy' | 'bold';
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
      <Text style={{ fontFamily: fonts.displayMedium, fontSize: Math.max(12, Math.round(size * 0.36)), color: ksh }}>KSh</Text>
      <Text style={{ fontFamily: fonts.figure, fontSize: size * 1.08, color, letterSpacing: -size / 40, fontVariant: ['lining-nums', 'tabular-nums'],
        fontWeight: weight === 'heavy' ? '500' : '500' }}>{shillings(minor)}</Text>
    </View>
  );
}

export function StatusPill({ tone, label }: { tone: 'good' | 'warn' | 'bad'; label: string }) {
  const c = { good: ['rgba(91,210,143,0.14)', H.mint, '#5BD28F'], warn: ['rgba(255,181,48,0.16)', '#FFD27A', H.gold], bad: ['rgba(242,139,130,0.16)', '#F6B1AA', '#F28B82'] }[tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start', paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: c[0] }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c[2] }} />
      <Text style={{ color: c[1], fontSize: 12.5, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

export function GoldButton({ label, icon, onPress, small }: { label: string; icon?: IconName; onPress: () => void; small?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [s.gold, small && { height: 46, paddingHorizontal: 18 }, pressed && { transform: [{ scale: 0.98 }], opacity: 0.94 }]}>
      {icon && <Ionicons name={icon} size={19} color="#0B1714" />}
      <Text style={{ color: '#0B1714', fontSize: small ? 14.5 : 16, fontWeight: '800' }}>{label}</Text>
    </Pressable>
  );
}

/** Weekly payments as a row of circles: ticked when paid, ringed for the next one. */
export function PayTrack({ steps }: { steps: { label: string; state: 'paid' | 'next' | 'todo' | 'late' }[] }) {
  const shown = steps.slice(0, 8);
  const paidUpTo = shown.filter((x) => x.state === 'paid').length;
  const n = shown.length;
  return (
    <View style={{ position: 'relative' }}>
      {n > 1 && <View style={[s.trackLine, { left: `${50 / n}%`, right: `${50 / n}%` }]} />}
      {n > 1 && paidUpTo > 0 && <View style={[s.trackLine, { left: `${50 / n}%`, width: `${(Math.min(paidUpTo, n - 1) / n) * 100}%`, backgroundColor: H.gold }]} />}
      <View style={{ flexDirection: 'row' }}>
        {shown.map((x, i) => (
          <View key={i} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
            {x.state === 'paid' ? (
              <View style={[s.dot, { backgroundColor: H.gold }]}><Ionicons name="checkmark" size={17} color={H.bg} /></View>
            ) : x.state === 'late' ? (
              <View style={[s.dot, { backgroundColor: '#F28B82' }]}><Ionicons name="alert" size={16} color={H.bg} /></View>
            ) : x.state === 'next' ? (
              <View style={[s.dot, { borderWidth: 2, borderColor: H.gold, backgroundColor: H.bg }]} />
            ) : (
              <View style={[s.dot, { borderWidth: 2, borderColor: 'rgba(248,246,239,0.28)', backgroundColor: H.bg }]} />
            )}
            <Text style={{ fontSize: 11.5, color: H.soft }}>{x.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function Tile({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [{ flex: 1, alignItems: 'center', gap: 8 }, pressed && { opacity: 0.8 }]}>
      <View style={s.tile}><Ionicons name={icon} size={23} color={colors.green} /></View>
      <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.ink, textAlign: 'center' }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function SoftCard({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

const TONES = {
  green: ['#E6F3EC', '#0A322E'], gold: ['#FFF3DA', '#8A5A00'], good: ['#E6F3EC', '#1E7A4C'], grey: ['#EEF1EC', '#5E6B66'], red: ['#FCE9E6', '#B3261E'],
} as const;

export function TaskRow({ icon, tone = 'green', title, sub, count, action, onPress, right, last }: {
  icon: IconName; tone?: keyof typeof TONES; title: string; sub?: string; count?: number; action?: string; onPress?: () => void; right?: ReactNode; last?: boolean;
}) {
  const [bg, fg] = TONES[tone];
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8 }, !last && { borderBottomWidth: 1, borderBottomColor: colors.line }]}>
      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={19} color={fg} />
        {!!count && (
          <View style={s.badge}><Text style={{ color: H.gold, fontSize: 10.5, fontWeight: '800' }}>{count}</Text></View>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontWeight: '600', fontSize: 14.5, color: colors.ink }}>{title}</Text>
        {!!sub && <Text style={{ fontSize: 12.5, color: colors.muted }}>{sub}</Text>}
      </View>
      {right}
      {action && onPress && (
        <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.dark, pressed && { opacity: 0.85 }]}>
          <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13.5 }}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function Chip({ label, count, on, danger, onPress }: { label: string; count?: number; on?: boolean; danger?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: !!on }} onPress={onPress}
      style={[s.chip, on ? { backgroundColor: H.bg, borderColor: H.bg } : null]}>
      <Text style={{ fontWeight: on ? '700' : '600', fontSize: 13.5, color: on ? '#FFFFFF' : colors.ink }}>
        {label}{count != null ? ' ' : ''}
        {count != null && <Text style={{ color: on ? H.gold : danger ? colors.danger : colors.muted, fontWeight: '700' }}>{count}</Text>}
      </Text>
    </Pressable>
  );
}

export function DarkButton({ label, onPress, ghost }: { label: string; onPress: () => void; ghost?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.dark, ghost && { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }, pressed && { opacity: 0.85 }]}>
      <Text style={{ color: ghost ? colors.green : '#FFFFFF', fontWeight: '700', fontSize: 13.5 }}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [{ width: 42, height: 42, borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.8 }]}>
      <Ionicons name={icon} size={18} color={colors.green} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  hero: {
    backgroundColor: H.bg, borderRadius: 26, padding: 20, gap: 14, overflow: 'hidden', borderWidth: 1, borderColor: H.brass,
    shadowColor: '#0A322E', shadowOpacity: 0.28, shadowRadius: 26, shadowOffset: { width: 0, height: 16 }, elevation: 8,
  },
  ring: { position: 'absolute', right: -70, top: -70, width: 190, height: 190, borderRadius: 95, borderWidth: 1, borderColor: 'rgba(210,178,124,0.38)' },
  ring2: { position: 'absolute', right: -40, top: -40, width: 130, height: 130, borderRadius: 65, borderWidth: 1, borderColor: 'rgba(210,178,124,0.22)' },
  gold: {
    height: 54, borderRadius: 16, backgroundColor: H.gold, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 20,
    borderBottomWidth: 2, borderBottomColor: 'rgba(0,0,0,0.12)',
  },
  trackLine: { position: 'absolute', top: 14, height: 2, backgroundColor: 'rgba(248,246,239,0.16)' },
  dot: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  tile: {
    width: 60, height: 60, borderRadius: 20, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line,
    shadowColor: '#0A322E', shadowOpacity: 0.06, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 2,
  },
  card: {
    backgroundColor: colors.card, borderRadius: 22, paddingHorizontal: 16, borderWidth: 1, borderColor: colors.line,
    shadowColor: '#0A322E', shadowOpacity: 0.06, shadowRadius: 22, shadowOffset: { width: 0, height: 10 }, elevation: 2,
  },
  badge: {
    position: 'absolute', top: -6, right: -6, minWidth: 19, height: 19, paddingHorizontal: 5, borderRadius: 10, backgroundColor: H.bg,
    alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFFFF',
  },
  dark: { height: 40, paddingHorizontal: 13, borderRadius: 13, backgroundColor: H.bg, alignItems: 'center', justifyContent: 'center' },
  chip: { height: 38, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
});

/** Pesara's admin mark: a gold eight-point star (two crossed squares) with a gold centre, on deep emerald. */
export function AdminMark({ size = 44 }: { size?: number }) {
  const sq = Math.round(size * 0.4);
  const line = Math.max(1.5, size * 0.045);
  const square = (rotate: string): ViewStyle => ({
    position: 'absolute', width: sq, height: sq, borderWidth: line, borderColor: H.gold, borderRadius: size * 0.04, transform: [{ rotate }],
  });
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.32, backgroundColor: H.bg, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: H.brass }}>
      <View style={square('0deg')} />
      <View style={square('45deg')} />
      <View style={{ width: size * 0.13, height: size * 0.13, borderRadius: size, backgroundColor: H.gold }} />
    </View>
  );
}
