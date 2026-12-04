// Pesara's loading moment: a duka shelf being restocked. Three boxes of stock drop onto a brass
// shelf one after another (each lands with a small squash), sit for a beat, then slide off to the
// right and the shelf is restocked again. While a member pulls down to refresh, the boxes land in
// step with the pull, so the shelf is full exactly when letting go will refresh.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { colors } from '@/theme';
import { tr } from '@/lib/i18n';

const native = Platform.OS !== 'web';
const BOX = 16;
// Where each box sits on the shelf (x, y from the shelf top) and when it lands (0..1 of a cycle).
const BOXES = [
  { x: 6, y: 0, land: 0.14, color: colors.green },
  { x: 26, y: 0, land: 0.28, color: colors.yellow },
  { x: 16, y: -BOX - 2, land: 0.42, color: colors.green },
];
const FULL = 0.45; // all three boxes are on the shelf
const CAPTIONS = ['Restocking the shelf', 'Counting the shillings', 'Checking the passbook'];

function Box({ t, i }: { t: Animated.AnimatedInterpolation<number>; i: number }) {
  const b = BOXES[i];
  const start = b.land - 0.12;
  const drop = t.interpolate({
    inputRange: [0, start, b.land, b.land + 0.03, b.land + 0.06, 1],
    outputRange: [-46, -46, 0, -4, 0, 0],
    extrapolate: 'clamp',
  });
  const squash = t.interpolate({
    inputRange: [0, b.land - 0.005, b.land, b.land + 0.04, 1],
    outputRange: [1, 1, 0.78, 1, 1],
    extrapolate: 'clamp',
  });
  const appear = t.interpolate({ inputRange: [0, start, start + 0.02, 0.78, 0.94, 1], outputRange: [0, 0, 1, 1, 0, 0], extrapolate: 'clamp' });
  const slide = t.interpolate({ inputRange: [0, 0.78, 0.94, 1], outputRange: [0, 0, 34, 34], extrapolate: 'clamp' });
  return (
    <Animated.View
      style={[
        styles.box,
        { left: b.x, top: b.y - BOX, backgroundColor: b.color, opacity: appear,
          transform: [{ translateX: slide }, { translateY: drop }, { scaleY: squash }] },
      ]}>
      <View style={[styles.tape, { backgroundColor: b.color === colors.yellow ? colors.green : colors.yellow }]} />
    </Animated.View>
  );
}

/** The restocking animation. Loops on its own, or follows `progress` (0..1) while pulling. */
export function RestockLoader({ progress, caption = true, size = 1 }: { progress?: Animated.Value; caption?: boolean; size?: number }) {
  const loop = useRef(new Animated.Value(0)).current;
  const [line, setLine] = useState(0);

  useEffect(() => {
    if (progress) return;
    const a = Animated.loop(Animated.timing(loop, { toValue: 1, duration: 1900, easing: Easing.linear, useNativeDriver: native }));
    a.start();
    const id = setInterval(() => setLine((n) => (n + 1) % CAPTIONS.length), 1900);
    return () => { a.stop(); clearInterval(id); };
  }, [progress, loop]);

  const t = progress
    ? progress.interpolate({ inputRange: [0, 1], outputRange: [0, FULL], extrapolate: 'clamp' })
    : loop.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });
  return (
    <View style={{ alignItems: 'center', gap: 8 }} accessibilityRole="progressbar" accessibilityLabel={tr('Loading')}>
      <View style={{ width: 48, height: 46, transform: [{ scale: size }] }}>
        <View style={styles.stage}>
          {BOXES.map((_, i) => <Box key={i} t={t} i={i} />)}
        </View>
        <View style={styles.shelf} />
        <View style={[styles.leg, { left: 4 }]} />
        <View style={[styles.leg, { right: 4 }]} />
      </View>
      {caption && !progress && <Text style={styles.caption}>{tr(CAPTIONS[line])}</Text>}
    </View>
  );
}

const TRIGGER = 76; // pull this far (px) and let go to refresh

/**
 * A ScrollView with pull-to-refresh that works on phones in the browser as well as in the app.
 * The browser's own pull-to-refresh does not reach inside the app, so on the web we follow the
 * finger ourselves; in the native app the system refresh control is used.
 */
// The screen's scroll view that is open now, so a screen can bring a confirmation into view after saving.
let openScroll: { scrollTo: (o: { y: number; animated?: boolean }) => void } | null = null;
/** Scroll the open screen back to the top (e.g. to show a "Sent" message placed there). */
export function scrollToTop() { openScroll?.scrollTo({ y: 0, animated: true }); }

export function PullScrollView({ onRefresh, children, contentContainerStyle, style }: {
  onRefresh?: () => unknown | Promise<unknown>;
  children: ReactNode;
  contentContainerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
}) {
  const pull = useRef(new Animated.Value(0)).current;
  const progress = useRef(new Animated.Value(0)).current;
  const scrollY = useRef(0);
  const startY = useRef<number | null>(null);
  const current = useRef(0);
  const [refreshing, setRefreshing] = useState(false);
  const busy = useRef(false);

  async function run() {
    if (!onRefresh || busy.current) return;
    busy.current = true;
    setRefreshing(true);
    const started = Date.now();
    try { await onRefresh(); } finally {
      // Let the shelf finish at least one restock so it never flickers.
      const wait = Math.max(0, 1100 - (Date.now() - started));
      setTimeout(() => {
        Animated.timing(pull, { toValue: 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
        setRefreshing(false);
        busy.current = false;
      }, wait);
    }
  }

  if (native || !onRefresh) {
    return (
      <ScrollView ref={(r) => { if (r) openScroll = r; }} style={style} contentContainerStyle={contentContainerStyle} keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={run} tintColor={colors.green} colors={[colors.green]} /> : undefined}>
        {children}
      </ScrollView>
    );
  }

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => { scrollY.current = e.nativeEvent.contentOffset.y; };
  const touchY = (e: { nativeEvent: { touches?: ArrayLike<{ pageY: number }>; pageY?: number } }) =>
    e.nativeEvent.touches?.[0]?.pageY ?? e.nativeEvent.pageY ?? 0;

  return (
    <View style={[{ flex: 1 }, style]}>
      <Animated.View pointerEvents="none" style={[styles.indicator, {
        opacity: pull.interpolate({ inputRange: [0, 18, TRIGGER], outputRange: [0, 0.4, 1], extrapolate: 'clamp' }),
        transform: [{ translateY: pull.interpolate({ inputRange: [0, TRIGGER * 2], outputRange: [-36, TRIGGER - 36], extrapolate: 'clamp' }) }],
      }]}>
        {refreshing ? <RestockLoader caption={false} /> : <RestockLoader progress={progress} caption={false} />}
      </Animated.View>
      <ScrollView
        ref={(r) => { if (r) openScroll = r; }}
        style={{ flex: 1, overscrollBehaviorY: 'contain' } as ViewStyle}
        contentContainerStyle={{ flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={onScroll}
        onTouchStart={(e) => { if (!busy.current && scrollY.current <= 0) startY.current = touchY(e); }}
        onTouchMove={(e) => {
          if (startY.current == null) return;
          const dy = touchY(e) - startY.current;
          if (dy <= 0 || scrollY.current > 0) { current.current = 0; pull.setValue(0); progress.setValue(0); return; }
          const d = Math.min(dy * 0.5, TRIGGER * 1.6);
          current.current = d;
          pull.setValue(d);
          progress.setValue(Math.min(d / TRIGGER, 1));
        }}
        onTouchEnd={() => {
          if (startY.current == null) return;
          startY.current = null;
          if (current.current >= TRIGGER) {
            Animated.timing(pull, { toValue: TRIGGER, duration: 160, useNativeDriver: false }).start();
            run();
          } else {
            Animated.timing(pull, { toValue: 0, duration: 200, useNativeDriver: false }).start();
          }
          current.current = 0;
        }}>
        <Animated.View style={[contentContainerStyle, { transform: [{ translateY: pull }] }]}>
          {children}
        </Animated.View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { position: 'absolute', left: 0, right: 0, top: 30, height: 0 },
  box: { position: 'absolute', width: BOX, height: BOX, borderRadius: 3, overflow: 'hidden' },
  tape: { position: 'absolute', left: BOX / 2 - 2, top: 0, width: 4, height: BOX, opacity: 0.85 },
  shelf: { position: 'absolute', left: 0, right: 0, top: 30, height: 3, borderRadius: 2, backgroundColor: colors.brass },
  leg: { position: 'absolute', top: 33, width: 3, height: 10, borderRadius: 2, backgroundColor: colors.brass },
  caption: { fontSize: 13, color: colors.muted, letterSpacing: 0.2 },
  indicator: { position: 'absolute', left: 0, right: 0, top: 0, alignItems: 'center', zIndex: 2 },
});
