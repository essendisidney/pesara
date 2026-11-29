import type { ReactNode } from 'react';
import { router } from 'expo-router';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, radius, space } from '@/theme';

export function Screen({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.body}>{children}</View>
    </SafeAreaView>
  );
}

export function ScrollScreen({ children, title, back = true }: { children: ReactNode; title?: string; back?: boolean }) {
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      {(title || back) && (
        <View style={styles.header}>
          {back && (
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={12}>
              <Text style={styles.back}>‹ Back</Text>
            </Pressable>
          )}
          {title && <Text style={styles.headerTitle}>{title}</Text>}
        </View>
      )}
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  return <Text style={styles.heading}>{children}</Text>;
}

export function Row({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel]}>{label}</Text>
      <Text style={[styles.rowValue, strong && { fontWeight: '800' }]}>{value}</Text>
    </View>
  );
}

export function Pill({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'good' | 'warn' | 'bad' }) {
  const bg = { neutral: '#ECEDE6', good: '#DCEFE3', warn: '#FFF0CC', bad: '#F8DEDC' }[tone];
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <Text style={styles.pillText}>{label}</Text>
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
    <View style={{ gap: space.xs }}>
      <Text style={styles.label}>{label}</Text>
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

export function Loading() {
  return <ActivityIndicator color={colors.green} style={{ marginTop: space.xl }} />;
}

export function Mark({ size = 56 }: { size?: number }) {
  // The Pesara mark: a dark green stem with a yellow ring, on cream.
  const u = size / 160;
  return (
    <View style={[styles.mark, { width: size, height: size, borderRadius: 40 * u }]}>
      <View
        style={{
          position: 'absolute',
          left: 39.5 * u,
          top: 27.5 * u,
          width: 25 * u,
          height: 107 * u,
          borderRadius: 12.5 * u,
          backgroundColor: colors.green,
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: 67 * u,
          top: 32 * u,
          width: 64 * u,
          height: 64 * u,
          borderRadius: 32 * u,
          borderWidth: 19 * u,
          borderColor: colors.yellow,
        }}
      />
    </View>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={styles.title}>{children}</Text>;
}

export function Body({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return <Text style={[styles.text, muted && { color: colors.muted }]}>{children}</Text>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return <Text style={styles.error}>{children}</Text>;
}

export function Button({
  label,
  onPress,
  loading,
  disabled,
  variant = 'primary',
}: {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'ghost';
}) {
  const ghost = variant === 'ghost';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        ghost && styles.buttonGhost,
        (disabled || loading) && { opacity: 0.5 },
        pressed && { opacity: 0.85 },
      ]}>
      {loading ? (
        <ActivityIndicator color={ghost ? colors.green : colors.ink} />
      ) : (
        <Text style={[styles.buttonText, ghost && { color: colors.green }]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: space.xs }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.muted} style={styles.input} {...props} />
    </View>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  body: { flex: 1, padding: space.lg, gap: space.md },
  mark: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
  title: { fontSize: 28, fontWeight: '800', color: colors.ink },
  text: { fontSize: 16, lineHeight: 23, color: colors.ink },
  error: { fontSize: 14, color: colors.danger },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: 14,
    fontSize: 18,
    color: colors.ink,
  },
  button: {
    backgroundColor: colors.yellow,
    borderRadius: radius.md,
    paddingVertical: 16,
    alignItems: 'center',
  },
  buttonGhost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.green },
  buttonText: { fontSize: 16, fontWeight: '700', color: colors.ink },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  back: { fontSize: 16, fontWeight: '600', color: colors.green },
  headerTitle: { fontSize: 18, fontWeight: '800', color: colors.ink, flexShrink: 1 },
  scroll: { padding: space.lg, gap: space.md, paddingBottom: 64 },
  heading: { fontSize: 18, fontWeight: '800', color: colors.ink, marginTop: space.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 6 },
  rowLabel: { fontSize: 15, color: colors.muted, flexShrink: 1 },
  rowValue: { fontSize: 15, color: colors.ink, fontWeight: '600', textAlign: 'right', flexShrink: 1 },
  pill: { alignSelf: 'flex-start', borderRadius: 99, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { fontSize: 12, fontWeight: '700', color: colors.ink },
  segmented: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  segment: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, borderRadius: 99, paddingHorizontal: 14, paddingVertical: 9 },
  segmentOn: { backgroundColor: colors.green, borderColor: colors.green },
  segmentText: { fontSize: 14, fontWeight: '600', color: colors.ink },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.sm,
    borderWidth: 1,
    borderColor: colors.line,
  },
});
