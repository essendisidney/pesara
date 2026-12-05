// The new look's shared pieces: hide amounts, numbers that count up, round shortcuts,
// a full-screen "Paid" receipt and a step timeline.
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from 'react';
import { Animated, Easing, Pressable, Text, View } from 'react-native';

import { H, shillings } from '@/components/premium';
import { useT } from '@/lib/i18n';
import { colors, fonts } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

// ---- Hide amounts (one switch for the whole app, kept on this phone) ----
const KEY = 'pesara.hideAmounts';
let hidden = (() => { try { return typeof window !== 'undefined' && window.localStorage?.getItem(KEY) === '1'; } catch { return false; } })();
const subs = new Set<() => void>();
export function setHidden(v: boolean) {
  hidden = v;
  try { window.localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* storage off: this visit only */ }
  subs.forEach((f) => f());
}
export function useHidden() {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => hidden, () => false);
}
/** "KSh 1,190", or dots while amounts are hidden. */
export function useKsh() {
  const h = useHidden();
  return (minor: number) => (h ? 'KSh ••••' : `KSh ${shillings(minor)}`);
}

export function HideButton({ light }: { light?: boolean }) {
  const h = useHidden();
  const t = useT();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={h ? t('Show amounts') : t('Hide amounts')} hitSlop={6}
      onPress={() => setHidden(!h)}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
        backgroundColor: light ? colors.card : 'rgba(255,255,255,0.10)', opacity: pressed ? 0.8 : 1 })}>
      <Ionicons name={h ? 'eye-off-outline' : 'eye-outline'} size={22} color={light ? colors.ink : H.soft} />
    </Pressable>
  );
}

// ---- A big amount that counts up when it first shows ----
export function BigMoney({ minor, size = 52, color = H.cream, ksh = H.soft }: { minor: number; size?: number; color?: string; ksh?: string }) {
  const h = useHidden();
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = from.current, end = minor, t0 = Date.now(), ms = 650;
    let raf = 0;
    const tick = () => {
      const p = Math.min(1, (Date.now() - t0) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(start + (end - start) * e));
      if (p < 1) raf = requestAnimationFrame(tick); else from.current = end;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [minor]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }} accessible accessibilityLabel={h ? 'Amount hidden' : `KSh ${shillings(minor)}`}>
      <Text style={{ fontFamily: fonts.displayMedium, fontSize: Math.max(13, Math.round(size * 0.34)), color: ksh }}>KSh</Text>
      <Text style={{ fontFamily: fonts.figure, fontSize: size, color, letterSpacing: -size / 36, fontVariant: ['lining-nums', 'tabular-nums'] }}>
        {h ? '••••' : shillings(shown)}
      </Text>
    </View>
  );
}

// ---- Thin progress bar ----
export function Bar({ done, total, track = 'rgba(255,255,255,0.14)', fill = H.gold }: { done: number; total: number; track?: string; fill?: string }) {
  const pct = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0;
  return (
    <View style={{ height: 8, borderRadius: 4, backgroundColor: track, overflow: 'hidden' }}>
      <View style={{ width: `${pct * 100}%`, height: 8, borderRadius: 4, backgroundColor: fill }} />
    </View>
  );
}

// ---- Round shortcut ----
export function Shortcut({ icon, label, onPress, primary }: { icon: IconName; label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => ({ flex: 1, alignItems: 'center', gap: 8, opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.96 : 1 }] })}>
      <View style={{ width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: primary ? H.gold : colors.greenSoft }}>
        <Ionicons name={icon} size={26} color={colors.green} />
      </View>
      <Text style={{ fontSize: 13, fontWeight: '600', color: colors.ink, textAlign: 'center' }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

// ---- Full-screen "Paid" ----
export function PaidScreen({ amountMinor, reference, rows, done, total, note, onDone }: {
  amountMinor: number; reference?: string | null; rows: { label: string; value: string }[];
  done?: number; total?: number; note?: string; onDone: () => void;
}) {
  const t = useT();
  const pop = useRef(new Animated.Value(0)).current;
  const tick = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.sequence([
      Animated.timing(pop, { toValue: 1, duration: 320, easing: Easing.out(Easing.back(1.6)), useNativeDriver: true }),
      Animated.timing(tick, { toValue: 1, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start();
    try { (navigator as Navigator & { vibrate?: (n: number) => void }).vibrate?.(30); } catch { /* no buzz on this phone */ }
  }, [pop, tick]);
  return (
    <View style={{ flex: 1, backgroundColor: H.bg, paddingHorizontal: 22, paddingTop: 40, paddingBottom: 32 }}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
        <Animated.View style={{ width: 120, height: 120, borderRadius: 60, backgroundColor: H.gold, alignItems: 'center', justifyContent: 'center',
          opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }}>
          <Animated.View style={{ opacity: tick, transform: [{ scale: tick.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }}>
            <Ionicons name="checkmark" size={64} color={H.bg} />
          </Animated.View>
        </Animated.View>
        <BigMoney minor={amountMinor} size={52} />
        <Text style={{ fontSize: 17, color: H.soft }}>{t('Paid. Asante!')}</Text>
      </View>
      {(rows.length > 0 || total) && (
        <View style={{ backgroundColor: 'rgba(0,0,0,0.18)', borderRadius: 22, padding: 18, gap: 12, marginBottom: 18 }}>
          {reference ? <Line label={t('M-Pesa code')} value={reference} /> : null}
          {rows.map((r) => <Line key={r.label} label={r.label} value={r.value} />)}
          {total ? <Bar done={done ?? 0} total={total} track="rgba(255,255,255,0.10)" /> : null}
          {note ? <Text style={{ fontSize: 13, color: H.soft, lineHeight: 19 }}>{note}</Text> : null}
        </View>
      )}
      <Pressable accessibilityRole="button" onPress={onDone}
        style={({ pressed }) => ({ height: 60, borderRadius: 30, backgroundColor: H.gold, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.92 : 1 })}>
        <Text style={{ color: H.bg, fontSize: 18, fontWeight: '800' }}>{t('Done')}</Text>
      </Pressable>
    </View>
  );
}
function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
      <Text style={{ fontSize: 15, color: H.soft }}>{label}</Text>
      <Text style={{ fontSize: 15, color: H.cream, fontWeight: '600' }}>{value}</Text>
    </View>
  );
}

// ---- Step timeline (order tracker) ----
export type Step = { title: string; when?: string; state: 'done' | 'now' | 'later' };
export function Timeline({ steps }: { steps: Step[] }) {
  return (
    <View>
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        const dot = s.state === 'done' ? { bg: H.gold, border: H.gold } : s.state === 'now' ? { bg: colors.card, border: colors.green } : { bg: colors.card, border: colors.line };
        return (
          <View key={i} style={{ flexDirection: 'row', gap: 14 }}>
            <View style={{ alignItems: 'center', width: 28 }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: dot.bg, borderWidth: 2, borderColor: dot.border, alignItems: 'center', justifyContent: 'center' }}>
                {s.state === 'done' && <Ionicons name="checkmark" size={16} color={colors.green} />}
                {s.state === 'now' && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.green }} />}
              </View>
              {!last && <View style={{ width: 2, flex: 1, minHeight: 18, backgroundColor: s.state === 'done' ? H.gold : colors.line }} />}
            </View>
            <View style={{ flex: 1, paddingBottom: last ? 0 : 16, gap: 2 }}>
              <Text style={{ fontSize: 15.5, fontWeight: s.state === 'now' ? '800' : '600', color: s.state === 'later' ? colors.muted : colors.ink }}>{s.title}</Text>
              {s.when ? <Text style={{ fontSize: 13, color: colors.muted }}>{s.when}</Text> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
