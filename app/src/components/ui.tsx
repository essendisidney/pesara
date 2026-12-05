import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, fonts, radius, shadow, space } from '@/theme';

import { PullScrollView, RestockLoader } from './refresh';
import { tr } from '@/lib/i18n';

export type IconName = ComponentProps<typeof Ionicons>['name'];

// ---------------------------------------------------------------- layout
// In the browser a new screen would otherwise appear in one hard cut. Its content settles in instead:
// a quick fade with a slight rise, run by the browser itself (no JavaScript per frame). Only the content
// moves; the screen's background is there from the first frame, so nothing flashes behind it.
const calm = Platform.OS === 'web' && typeof window !== 'undefined'
  && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const enter = calm ? webStyles().enter : null;

export function Screen({ children, dark }: { children: ReactNode; dark?: boolean }) {
  return (
    <SafeAreaView style={[styles.screen, dark && { backgroundColor: colors.greenDeep }]}>
      <View style={[styles.body, !dark && enter]}>{children}</View>
    </SafeAreaView>
  );
}

// Direction C: the dark green that fills the top of a screen (same as the home cards).
export const TOP_GREEN = '#0A322E';

// The top of every screen is a soft green gradient with a lime glow (web: CSS; phones: the plain green).
export const TOP_GRADIENT = Platform.OS === 'web'
  ? ({ backgroundImage: 'radial-gradient(110% 70% at 90% 0%, rgba(200,241,105,0.28) 0%, rgba(200,241,105,0) 55%), radial-gradient(80% 60% at 0% 60%, rgba(46,140,120,0.45) 0%, rgba(46,140,120,0) 60%), linear-gradient(180deg, #0E4A43 0%, #0A322E 100%)' } as object)
  : {};

/** Frosted glass for a card that floats on the green top: see-through, blurred, thin light edge. */
export const GLASS = {
  backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)',
  shadowColor: '#000', shadowOpacity: 0.22, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 6,
  ...(Platform.OS === 'web' ? { backdropFilter: 'blur(22px) saturate(140%)', WebkitBackdropFilter: 'blur(22px) saturate(140%)' } : {}),
} as const;

/** A glass card on the green top. */
export function GlassCard({ children }: { children: ReactNode }) {
  return <View style={[GLASS as object, { borderRadius: 28, padding: 20, gap: 16 }]}>{children}</View>;
}

/** The full-green top of a screen with the light sheet curving over its bottom edge. Put it first inside a screen with padding space.lg. */
export function GreenTop({ children, offsetTop = space.lg }: { children: ReactNode; offsetTop?: number }) {
  return (
    <>
      <View style={[{ backgroundColor: TOP_GREEN, marginHorizontal: -space.lg, marginTop: -offsetTop, paddingHorizontal: space.lg, paddingTop: offsetTop, paddingBottom: 48, gap: 14 }, TOP_GRADIENT]}>
        {children}
      </View>
      <View style={{ backgroundColor: colors.paper, marginHorizontal: -space.lg, marginTop: -46, marginBottom: -14, height: 32, borderTopLeftRadius: 32, borderTopRightRadius: 32 }} />
    </>
  );
}

/** Back, or home when the screen was opened directly (a link from an SMS, a refresh) and there is nowhere to go back to. */
export function goBack() {
  if (router.canGoBack()) router.back(); else router.replace('/');
}

export function ScrollScreen({ children, title, back = true, onRefresh, top }: {
  children: ReactNode; title?: string; back?: boolean; onRefresh?: () => unknown | Promise<unknown>;
  /** Content for a full-green top under the title (Direction C). */
  top?: ReactNode;
}) {
  return (
    // Every screen opens the same way: green header, light sheet curving up under it. A screen with a
    // `top` puts its glass card in the green; one without just gets the green header and the curve.
    <SafeAreaView style={[styles.screen, { backgroundColor: TOP_GREEN }, TOP_GRADIENT]} edges={['top', 'left', 'right']}>
      <View style={[{ flex: 1 }, enter]}>
      {(title || back) && (
        <View style={styles.header}>
          {back && (
            <Pressable accessibilityRole="button" accessibilityLabel={tr('Back')} onPress={goBack} hitSlop={12}
              style={[styles.backBtn, { backgroundColor: 'rgba(255,255,255,0.12)', shadowOpacity: 0 }]}>
              <Ionicons name="chevron-back" size={22} color="#F8F6EF" />
            </Pressable>
          )}
          {title && <Text style={[styles.headerTitle, { color: '#F8F6EF' }]} numberOfLines={1} accessibilityRole="header">{title}</Text>}
        </View>
      )}
      {/* The sheet's colour sits on the scroll view itself (not a stretched content box), so rows of chips
          that scroll sideways keep their own height on tall screens. */}
      <PullScrollView style={[{ backgroundColor: colors.paper }, top == null && { borderTopLeftRadius: 32, borderTopRightRadius: 32, marginTop: space.sm }]}
        contentContainerStyle={[styles.scroll, top == null && { paddingTop: space.lg }]} onRefresh={onRefresh}>
        {top != null && <GreenTop offsetTop={space.sm}><GlassCard>{top}</GlassCard></GreenTop>}
        {children}
      </PullScrollView>
      </View>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------- brand
export function Mark({ size = 56 }: { size?: number }) {
  // The locked Pesara P (23 Nov 2026), in a 96-unit grid: a yellow ring tucked behind a dark green
  // rounded stem, with a thin cream gap around the stem. The shape is unchanged; the finish is premium:
  // an ivory enamel tile with a brass hairline, a gold-leaf gradient on the ring, a lacquered emerald
  // stem with a light edge, and a soft glass sheen over the top.
  const k = (size * 0.66) / 96;
  const ox = size / 2 - 65 * k; // mark spans x 22..108, centre 65
  const oy = size / 2 - 60 * k; // mark spans y 12..108, centre 60
  const box = (x: number, y: number, w: number, h: number) => ({ position: 'absolute' as const, left: ox + x * k, top: oy + y * k, width: w * k, height: h * k });
  // Logo B (4 Dec 2026): green tile, cream stem, lime ring. 'ivory' is the tile colour the cut-outs show.
  const ivory = '#0C3D38';
  return (
    <View style={{ width: size, height: size, borderRadius: size / 4, ...styles.markShadow }}>
      <View style={[styles.mark, { width: size, height: size, borderRadius: size / 4, backgroundColor: ivory }]}>
        {/* ring: gold-leaf gradient disc with the ivory centre cut out */}
        <LinearGradient colors={['#DDF99A', '#C8F169', '#A6D447']} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
          style={[box(40, 12, 68, 68), { borderRadius: 34 * k }]} />
        <View style={[box(60, 32, 28, 28), { borderRadius: 14 * k, backgroundColor: ivory }]} />
        {/* cream gap around the stem */}
        <View style={[box(18, 8, 32, 104), { borderRadius: 16 * k, backgroundColor: ivory }]} />
        {/* stem: lacquered emerald with a light left edge */}
        <LinearGradient colors={['#FFFFFF', '#F8F5EA', '#E6E3D6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
          style={[box(22, 12, 24, 96), { borderRadius: 12 * k, overflow: 'hidden' }]}>
          <View style={{ position: 'absolute', left: 3 * k, top: 8 * k, bottom: 8 * k, width: 2.5 * k, borderRadius: 2 * k, backgroundColor: 'rgba(255,255,255,0.22)' }} />
        </LinearGradient>
        {/* glass sheen and brass hairline */}
        <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.14)', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0 }} end={{ x: 0, y: 0.55 }}
          style={[StyleSheet.absoluteFill, { borderRadius: size / 4 }]} />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: size / 4, borderWidth: Math.max(1, size / 64), borderColor: 'rgba(200,241,105,0.35)' }]} />
      </View>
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
    // Direction C: the main action is always lime with dark green text.
    primary: { bg: colors.yellow, fg: '#0A322E', border: colors.yellow },
    accent: { bg: colors.yellow, fg: colors.ink, border: colors.yellow },
    ghost: { bg: colors.fill, fg: colors.green, border: colors.fill },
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
        pressed && { opacity: 0.9, transform: [{ scale: 0.97 }] },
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

export function Field({ label, hint, onFocus, onBlur, ...props }: TextInputProps & { label: string; hint?: string }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput placeholderTextColor="#9AA8A2"
        style={[styles.input, focused && styles.inputFocus, props.multiline && { minHeight: 96, textAlignVertical: 'top' }]}
        onFocus={(e) => { setFocused(true); onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); onBlur?.(e); }}
        {...props} />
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
      <Pressable onPress={onPress} style={({ pressed }) => [styles.card, style, pressed && { transform: [{ scale: 0.985 }], opacity: 0.96 }]}>
        {children}
      </Pressable>
    );
  }
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Row({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, strong && { color: colors.ink, fontWeight: '700' }]}>{label}</Text>
      <Text style={[styles.rowValue, strong && { fontWeight: '800', fontSize: 16 }]}>{value}</Text>
    </View>
  );
}

export type TableColumn = { label: string; width?: number; align?: 'left' | 'right' };
export type TableRow = { key: string; cells: ReactNode[]; sub?: string; onPress?: () => void; children?: ReactNode };

/** A proper table: the first column takes the space left, the others are fixed-width and right-aligned
 *  with lining figures, so amounts line up down the page. Optional totals row at the bottom. */
export function Table({ columns, rows, total }: { columns: TableColumn[]; rows: TableRow[]; total?: ReactNode[] }) {
  const cell = (c: TableColumn, i: number) => (i === 0 ? { flex: 1, minWidth: 0 } : { width: c.width ?? 72 });
  const align = (c: TableColumn, i: number) => (c.align ?? (i === 0 ? 'left' : 'right'));
  return (
    <View>
      <View style={[styles.tr, styles.th]}>
        {columns.map((c, i) => <Text key={i} style={[styles.thText, cell(c, i), { textAlign: align(c, i) }]} numberOfLines={1}>{c.label}</Text>)}
      </View>
      {rows.map((r) => {
        const line = (
          <View style={styles.tr}>
            {r.cells.map((v, i) => (
              <View key={i} style={cell(columns[i], i)}>
                <Text style={[i === 0 ? styles.tdFirst : styles.td, { textAlign: align(columns[i], i) }]} numberOfLines={1}>{v}</Text>
                {i === 0 && r.sub ? <Text style={styles.tdSub} numberOfLines={1}>{r.sub}</Text> : null}
              </View>
            ))}
          </View>
        );
        return (
          <View key={r.key} style={styles.trWrap}>
            {r.onPress ? <Pressable onPress={r.onPress} accessibilityRole="button">{line}</Pressable> : line}
            {r.children}
          </View>
        );
      })}
      {total && (
        <View style={[styles.tr, styles.tfoot]}>
          {total.map((v, i) => <Text key={i} style={[styles.tfootText, cell(columns[i], i), { textAlign: align(columns[i], i) }]} numberOfLines={1}>{v}</Text>)}
        </View>
      )}
    </View>
  );
}

export function Pill({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'good' | 'warn' | 'bad' }) {
  const t = {
    neutral: { bg: colors.fill, fg: colors.ink },
    good: { bg: colors.greenSoft, fg: colors.good },
    warn: { bg: colors.yellowSoft, fg: colors.warnText },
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
    yellow: { bg: colors.yellow, fg: '#0A322E' },
    red: { bg: colors.dangerSoft, fg: colors.danger },
    light: { bg: 'rgba(255,255,255,0.14)', fg: '#fff' },
  }[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.32, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={name} size={size * 0.46} color={t.fg} />
    </View>
  );
}

export function ListItem({
  icon,
  iconNode,
  tone,
  title,
  subtitle,
  right,
  rightSub,
  onPress,
}: {
  icon: IconName;
  iconNode?: React.ReactNode;
  tone?: 'green' | 'yellow' | 'red';
  title: string;
  subtitle?: string;
  right?: string;
  rightSub?: string;
  onPress?: () => void;
}) {
  const content = (
    <View style={styles.listItem}>
      {iconNode ?? <IconCircle name={icon} tone={tone} />}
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
      {onPress && <Ionicons name="chevron-forward" size={18} color="#A9B5AF" />}
    </View>
  );
  return onPress ? (
    <Pressable onPress={onPress} style={({ pressed }) => pressed && { opacity: 0.6 }}>{content}</Pressable>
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
      <Text style={{ fontFamily: fonts.display, color: colors.green, fontSize: size * 0.4 }}>{initials}</Text>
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
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.sm },
  backBtn: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', ...shadow, shadowOpacity: 0.05 },
  headerTitle: { fontSize: 26, fontFamily: fonts.display, color: colors.ink, flexShrink: 1, letterSpacing: -0.6 },
  scroll: { padding: space.lg, paddingTop: space.sm, gap: 14, paddingBottom: 72 },
  mark: { overflow: 'hidden' },
  markShadow: { shadowColor: '#000', shadowOpacity: 0.28, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
  title: { fontSize: 32, lineHeight: 36, fontFamily: fonts.display, color: colors.ink, letterSpacing: -0.9 },
  text: { fontSize: 16, lineHeight: 23, color: colors.ink },
  headingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space.md },
  heading: { fontSize: 19, fontFamily: fonts.display, color: colors.ink, letterSpacing: -0.3 },
  headingAction: { fontSize: 14, fontWeight: '700', color: colors.green },
  errorBox: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: colors.dangerSoft, padding: 12, borderRadius: radius.md },
  error: { fontSize: 14, color: colors.danger, flex: 1, lineHeight: 20 },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted, letterSpacing: 0.1 },
  hint: { fontSize: 13, color: colors.muted },
  input: {
    borderWidth: 1.5,
    borderColor: colors.fill,
    backgroundColor: colors.fill,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: 14,
    fontSize: 17,
    color: colors.ink,
  },
  inputFocus: { borderColor: colors.green, backgroundColor: colors.card },
  button: { borderRadius: radius.pill, paddingVertical: 16, paddingHorizontal: 20, alignItems: 'center', borderWidth: 1 },
  buttonText: { fontSize: 16, fontWeight: '700', letterSpacing: 0.1 },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, gap: 10, borderWidth: 1, borderColor: colors.line, ...shadow },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.md, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  rowLabel: { fontSize: 15, color: colors.muted, flex: 1, minWidth: 0, lineHeight: 21 },
  rowValue: { fontSize: 15, color: colors.ink, fontWeight: '600', textAlign: 'right', maxWidth: '62%', lineHeight: 21, fontVariant: ['tabular-nums'] },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  trWrap: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  th: { paddingTop: 0, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: colors.line },
  thText: { fontSize: 12, fontWeight: '700', color: colors.muted, letterSpacing: 0.2 },
  td: { fontSize: 14, color: colors.ink, fontVariant: ['tabular-nums'] },
  tdFirst: { fontSize: 14, color: colors.ink, fontWeight: '700' },
  tdSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  tfoot: { borderTopWidth: 1, borderTopColor: colors.ink, marginTop: -StyleSheet.hairlineWidth },
  tfootText: { fontSize: 14, fontWeight: '800', color: colors.ink, fontVariant: ['tabular-nums'] },
  pill: { alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 5 },
  pillText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.1 },
  segmented: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  segment: { borderWidth: 1.5, borderColor: colors.fill, backgroundColor: colors.fill, borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 10 },
  segmentOn: { backgroundColor: colors.green, borderColor: colors.green },
  segmentText: { fontSize: 14, fontWeight: '600', color: colors.ink },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
  listTitle: { fontSize: 16, fontWeight: '700', color: colors.ink },
  listSub: { fontSize: 13, color: colors.muted },
  listRight: { fontSize: 16, fontFamily: fonts.displayMedium, color: colors.ink, fontVariant: ['tabular-nums'] },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.greenSoft, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: colors.yellow },
});

// Browser-only styles (react-native-web turns animationKeyframes into a CSS animation). 'backwards'
// leaves no transform behind once it ends, so sheets and pop-ups inside the screen are not affected.
function webStyles() {
  return StyleSheet.create({
    enter: {
      animationKeyframes: { '0%': { opacity: 0, transform: 'translateY(8px)' }, '100%': { opacity: 1, transform: 'translateY(0px)' } },
      animationDuration: '220ms',
      animationTimingFunction: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
      animationFillMode: 'backwards',
    } as unknown as ViewStyle,
  });
}
