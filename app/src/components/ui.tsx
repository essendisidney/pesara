import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, fonts, radius, shadow, space } from '@/theme';

import { PullScrollView, RestockLoader } from './refresh';

export type IconName = ComponentProps<typeof Ionicons>['name'];

// ---------------------------------------------------------------- layout
export function Screen({ children, dark }: { children: ReactNode; dark?: boolean }) {
  return (
    <SafeAreaView style={[styles.screen, dark && { backgroundColor: colors.greenDeep }]}>
      <View style={styles.body}>{children}</View>
    </SafeAreaView>
  );
}

export function ScrollScreen({ children, title, back = true, onRefresh }: {
  children: ReactNode; title?: string; back?: boolean; onRefresh?: () => unknown | Promise<unknown>;
}) {
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      {(title || back) && (
        <View style={styles.header}>
          {back && (
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={12} style={styles.backBtn}>
              <Ionicons name="chevron-back" size={22} color={colors.ink} />
            </Pressable>
          )}
          {title && <Text style={styles.headerTitle} numberOfLines={1}>{title}</Text>}
        </View>
      )}
      <PullScrollView contentContainerStyle={styles.scroll} onRefresh={onRefresh}>
        {children}
      </PullScrollView>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------- brand
export function Mark({ size = 56 }: { size?: number }) {
  // The locked Pesara P (23 Nov 2026), in a 96-unit grid: a yellow ring tucked behind a dark green
  // rounded stem, with a thin cream gap around the stem. The mark is centred on its own bounds.
  const k = (size * 0.66) / 96;
  const ox = size / 2 - 65 * k; // mark spans x 22..108, centre 65
  const oy = size / 2 - 60 * k; // mark spans y 12..108, centre 60
  const box = (x: number, y: number, w: number, h: number) => ({ position: 'absolute' as const, left: ox + x * k, top: oy + y * k, width: w * k, height: h * k });
  return (
    <View style={[styles.mark, { width: size, height: size, borderRadius: size / 4 }]}>
      <View style={[box(40, 12, 68, 68), { borderRadius: 34 * k, borderWidth: 20 * k, borderColor: colors.yellow }]} />
      <View style={[box(18, 8, 32, 104), { borderRadius: 16 * k, backgroundColor: colors.paper }]} />
      <View style={[box(22, 12, 24, 96), { borderRadius: 12 * k, backgroundColor: colors.green }]} />
    </View>
  );
}

// ---------------------------------------------------------------- text
export function Title({ children, light }: { children: ReactNode; light?: boolean }) {
  return <Text style={[styles.title, light && { color: '#fff' }]}>{children}</Text>;
}

export function Body({ children, muted, light }: { children: ReactNode; muted?: boolean; light?: boolean }) {
  return <Text style={[styles.text, muted && { color: colors.muted }, light && { color: 'rgba(255,255,255,0.8)' }]}>{children}</Text>;
}

export function Heading({ children, action, onAction }: { children: ReactNode; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.headingRow}>
      <Text style={styles.heading}>{children}</Text>
      {action && (
        <Pressable onPress={onAction} hitSlop={10}>
          <Text style={styles.headingAction}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <View style={styles.errorBox}>
      <Ionicons name="alert-circle" size={18} color={colors.danger} />
      <Text style={styles.error}>{children}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- controls
export function Button({
  label,
  onPress,
  loading,
  disabled,
  variant = 'primary',
  icon,
}: {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'accent' | 'ghost' | 'light';
  icon?: IconName;
}) {
  const v = {
    primary: { bg: colors.green, fg: '#fff', border: colors.green },
    accent: { bg: colors.yellow, fg: colors.ink, border: colors.yellow },
    ghost: { bg: 'transparent', fg: colors.green, border: colors.line },
    light: { bg: 'rgba(255,255,255,0.14)', fg: '#fff', border: 'transparent' },
  }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: v.bg, borderColor: v.border },
        (disabled || loading) && { opacity: 0.45 },
        pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] },
      ]}>
      {loading ? (
        <ActivityIndicator color={v.fg} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {icon && <Ionicons name={icon} size={18} color={v.fg} />}
          <Text style={[styles.buttonText, { color: v.fg }]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput placeholderTextColor="#A3AEA8" style={[styles.input, props.multiline && { minHeight: 90, textAlignVertical: 'top' }]} {...props} />
      {hint && <Text style={styles.hint}>{hint}</Text>}
    </View>
  );
}

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
}) {
  return (
    <View style={{ gap: 6 }}>
      {!!label && <Text style={styles.label}>{label}</Text>}
      <View style={styles.segmented}>
        {options.map((o) => (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityState={{ selected: value === o.value }}
            onPress={() => onChange(o.value)}
            style={[styles.segment, value === o.value && styles.segmentOn]}>
            <Text style={[styles.segmentText, value === o.value && { color: '#fff' }]}>{o.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- surfaces
export function Card({ children, style, onPress }: { children: ReactNode; style?: ViewStyle; onPress?: () => void }) {
  if (onPress) {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [styles.card, style, pressed && { opacity: 0.9 }]}>
        {children}
      </Pressable>
    );
  }
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Row({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, strong && { fontWeight: '800', fontSize: 16 }]}>{value}</Text>
    </View>
  );
}

export function Pill({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'good' | 'warn' | 'bad' }) {
  const t = {
    neutral: { bg: '#EEEDE6', fg: colors.ink },
    good: { bg: '#DCEFE3', fg: colors.good },
    warn: { bg: colors.yellowSoft, fg: '#8A5A00' },
    bad: { bg: colors.dangerSoft, fg: colors.danger },
  }[tone];
  return (
    <View style={[styles.pill, { backgroundColor: t.bg }]}>
      <Text style={[styles.pillText, { color: t.fg }]}>{label}</Text>
    </View>
  );
}

export function IconCircle({ name, tone = 'green', size = 44 }: { name: IconName; tone?: 'green' | 'yellow' | 'red' | 'light'; size?: number }) {
  const t = {
    green: { bg: colors.greenSoft, fg: colors.green },
    yellow: { bg: colors.yellowSoft, fg: '#A86A00' },
    red: { bg: colors.dangerSoft, fg: colors.danger },
    light: { bg: 'rgba(255,255,255,0.14)', fg: '#fff' },
  }[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={name} size={size * 0.48} color={t.fg} />
    </View>
  );
}

export function ListItem({
  icon,
  tone,
  title,
  subtitle,
  right,
  rightSub,
  onPress,
}: {
  icon: IconName;
  tone?: 'green' | 'yellow' | 'red';
  title: string;
  subtitle?: string;
  right?: string;
  rightSub?: string;
  onPress?: () => void;
}) {
  const content = (
    <View style={styles.listItem}>
      <IconCircle name={icon} tone={tone} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.listTitle} numberOfLines={1}>{title}</Text>
        {subtitle && <Text style={styles.listSub} numberOfLines={1}>{subtitle}</Text>}
      </View>
      {(right || rightSub) && (
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          {right && <Text style={styles.listRight}>{right}</Text>}
          {rightSub && <Text style={styles.listSub}>{rightSub}</Text>}
        </View>
      )}
      {onPress && <Ionicons name="chevron-forward" size={18} color="#B5BEB9" />}
    </View>
  );
  return onPress ? (
    <Pressable onPress={onPress} style={({ pressed }) => pressed && { opacity: 0.7 }}>{content}</Pressable>
  ) : content;
}

export function ProgressBar({ value, light }: { value: number; light?: boolean }) {
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View style={[styles.track, light && { backgroundColor: 'rgba(255,255,255,0.18)' }]}>
      <View style={[styles.fill, { width: `${pct * 100}%` }]} />
    </View>
  );
}

export function Avatar({ name, size = 44 }: { name?: string | null; size?: number }) {
  const initials = (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontWeight: '800', color: colors.ink, fontSize: size * 0.38 }}>{initials}</Text>
    </View>
  );
}

export function Loading() {
  return <View style={{ marginTop: space.xl }}><RestockLoader /></View>;
}

export function Empty({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  return (
    <View style={{ alignItems: 'center', gap: 10, paddingVertical: 32 }}>
      <IconCircle name={icon} size={56} />
      <Text style={styles.listTitle}>{title}</Text>
      <Text style={[styles.listSub, { textAlign: 'center', maxWidth: 260 }]}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  body: { flex: 1, padding: space.lg, gap: space.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line },
  headerTitle: { fontSize: 24, fontFamily: fonts.serif, color: colors.ink, flexShrink: 1, letterSpacing: -0.3 },
  scroll: { padding: space.lg, paddingTop: space.sm, gap: space.md, paddingBottom: 64 },
  mark: { backgroundColor: colors.paper, overflow: 'hidden' },
  title: { fontSize: 34, lineHeight: 39, fontFamily: fonts.serif, color: colors.ink, letterSpacing: -0.6 },
  text: { fontSize: 16, lineHeight: 23, color: colors.ink },
  headingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: space.sm },
  heading: { fontSize: 22, fontFamily: fonts.serif, color: colors.ink, letterSpacing: -0.2 },
  headingAction: { fontSize: 14, fontWeight: '700', color: colors.green },
  errorBox: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: colors.dangerSoft, padding: 12, borderRadius: radius.sm },
  error: { fontSize: 14, color: colors.danger, flex: 1, lineHeight: 20 },
  label: { fontSize: 14, fontWeight: '600', color: colors.muted },
  hint: { fontSize: 13, color: colors.muted },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: 15,
    fontSize: 17,
    color: colors.ink,
  },
  button: { borderRadius: radius.md, paddingVertical: 16, alignItems: 'center', borderWidth: 1 },
  buttonText: { fontSize: 16, fontWeight: '600', letterSpacing: 0.1 },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, gap: space.sm, borderWidth: 1, borderColor: colors.line, ...shadow },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  rowLabel: { fontSize: 15, color: colors.muted, flexShrink: 1 },
  rowValue: { fontSize: 15, color: colors.ink, fontWeight: '600', textAlign: 'right', flexShrink: 1 },
  pill: { alignSelf: 'flex-start', borderRadius: 99, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { fontSize: 12, fontWeight: '700' },
  segmented: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  segment: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 9 },
  segmentOn: { backgroundColor: colors.green, borderColor: colors.green },
  segmentText: { fontSize: 14, fontWeight: '600', color: colors.ink },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
  listTitle: { fontSize: 16, fontWeight: '700', color: colors.ink },
  listSub: { fontSize: 13, color: colors.muted },
  listRight: { fontSize: 16, fontWeight: '700', color: colors.ink },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.greenSoft, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: colors.yellow },
});
