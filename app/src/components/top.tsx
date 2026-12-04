// Small pieces for the green top of a screen (Direction C), so plain pages share one look.
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { fonts } from '@/theme';

export const T = { white: '#FFFFFF', soft: '#C9D6D2', lime: '#C8F169', bg: '#0A322E', line: 'rgba(255,255,255,0.15)', chip: 'rgba(255,255,255,0.12)' };
/** Short money for small figures: 48,200 · 259k · 1.2M (whole shillings from minor units). */
export function shortKsh(minor: number): string {
  const k = Math.round(minor / 100);
  if (k >= 1_000_000) return `${(k / 1_000_000).toFixed(k >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (k >= 100_000) return `${Math.round(k / 1000)}k`;
  return k.toLocaleString('en-KE');
}

type Icon = ComponentProps<typeof Ionicons>['name'];

/** Icon tile, title and one line under it. */
export function TopTitle({ icon, title, sub, right }: { icon?: Icon; title: string; sub?: string; right?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      {icon && (
        <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: T.lime, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={24} color={T.bg} />
        </View>
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: T.white, fontSize: 19, fontWeight: '800' }}>{title}</Text>
        {sub ? <Text style={{ color: T.soft, fontSize: 13.5, lineHeight: 19 }}>{sub}</Text> : null}
      </View>
      {right}
    </View>
  );
}

/** One big figure with its label. */
export function TopFigure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={{ color: T.soft, fontSize: 13.5 }}>{label}</Text>
      <Text style={{ color: T.white, fontFamily: fonts.figure, fontSize: 40, fontVariant: ['lining-nums'] }}>{value}</Text>
      {note ? <Text style={{ color: T.soft, fontSize: 13 }}>{note}</Text> : null}
    </View>
  );
}

/** A row of small figures under a thin line. The one marked lime stands out. */
export function TopStats({ items, line = true }: { items: { label: string; value: string; lime?: boolean; of?: number; pct?: number }[]; line?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10, ...(line ? { borderTopWidth: 1, borderTopColor: T.line, paddingTop: 12 } : {}) }}>
      {items.map((x) => (
        <View key={x.label} style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: T.soft, fontSize: 12 }} numberOfLines={2}>{x.label}</Text>
          <Text style={{ color: x.lime ? T.lime : T.white, fontFamily: fonts.figure, fontSize: 24, fontVariant: ['lining-nums'] }} numberOfLines={1} adjustsFontSizeToFit>{x.value}</Text>
          {x.pct != null && (
            <View style={{ height: 5, borderRadius: 3, backgroundColor: T.chip, overflow: 'hidden' }}>
              <View style={{ width: `${Math.max(0, Math.min(100, x.pct))}%`, height: 5, borderRadius: 3, backgroundColor: x.pct >= 100 ? T.lime : '#7FC6B4' }} />
            </View>
          )}
        </View>
      ))}
    </View>
  );
}

/** Soft small text on the green. */
export function TopNote({ children, icon }: { children: string; icon?: Icon }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
      {icon && <Ionicons name={icon} size={16} color={T.lime} style={{ marginTop: 2 }} />}
      <Text style={{ flex: 1, color: T.soft, fontSize: 13.5, lineHeight: 19 }}>{children}</Text>
    </View>
  );
}

/** Little see-through chips, e.g. steps or rules. */
export function TopChips({ items }: { items: { label: string; icon?: Icon; done?: boolean }[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {items.map((x) => (
        <View key={x.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: x.done ? T.lime : T.chip, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 }}>
          {x.icon && <Ionicons name={x.icon} size={15} color={x.done ? T.bg : T.lime} />}
          <Text style={{ color: x.done ? T.bg : T.white, fontWeight: '700', fontSize: 13 }}>{x.label}</Text>
        </View>
      ))}
    </View>
  );
}

/** A lime pill button on the green. */
export function TopButton({ label, icon, onPress }: { label: string; icon?: Icon; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={6}
      style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: T.lime, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10 }}>
      {icon && <Ionicons name={icon} size={17} color={T.bg} />}
      <Text style={{ color: T.bg, fontWeight: '800' }}>{label}</Text>
    </Pressable>
  );
}

/** While a screen loads: the same green top with soft placeholder bars, so the page never jumps from plain to green. */
export function TopSkeleton({ lines = 2 }: { lines?: number }) {
  const bar = (w: number | `${number}%`, h: number) => <View style={{ width: w, height: h, borderRadius: h / 2, backgroundColor: T.chip }} />;
  return (
    <View style={{ gap: 14 }} accessibilityLabel="Loading">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: T.chip }} />
        <View style={{ flex: 1, gap: 8 }}>{bar('60%', 16)}{bar('85%', 11)}</View>
      </View>
      {Array.from({ length: lines }).map((_, i) => <View key={i}>{bar(i ? '45%' : '70%', i ? 12 : 30)}</View>)}
    </View>
  );
}
