// A modern on/off switch row: icon, label, short explanation and a sliding switch, like phone settings.
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, Text, View } from 'react-native';

import { colors } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

export function Switch({ value, disabled }: { value: boolean; disabled?: boolean }) {
  const x = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(x, { toValue: value ? 1 : 0, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [value, x]);
  // Theme colours are CSS variables on the web, which cannot be animated, so the "on" colour fades in
  // over the "off" track instead.
  const left = x.interpolate({ inputRange: [0, 1], outputRange: [3, 23] });
  return (
    <View style={{ width: 50, height: 30, borderRadius: 15, backgroundColor: colors.line, opacity: disabled ? 0.45 : 1, justifyContent: 'center', overflow: 'hidden' }}>
      <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.green, opacity: x }} />
      <Animated.View style={{ position: 'absolute', left, width: 24, height: 24, borderRadius: 12, backgroundColor: '#fff',
        shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 2 }} />
    </View>
  );
}

export function ToggleRow({ icon, title, subtitle, value, onChange, disabled }: {
  icon: IconName; title: string; subtitle?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: value, disabled }} accessibilityLabel={title}
      disabled={disabled} onPress={() => onChange(!value)}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 4 }, pressed && { opacity: 0.85 }]}>
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={20} color={colors.green} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 15.5, fontWeight: '700', color: colors.ink }}>{title}</Text>
        {subtitle ? <Text style={{ fontSize: 13, color: colors.muted, lineHeight: 18 }}>{subtitle}</Text> : null}
      </View>
      <Switch value={value} disabled={disabled} />
    </Pressable>
  );
}
