// A calm grid of tools, grouped by the job they belong to, instead of a long wall of buttons.
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';

import { BRASS } from '@/components/lux';
import { colors, fonts } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];
export type Tool = { label: string; icon: IconName; onPress: () => void };

export function ToolGroup({ title, tools }: { title: string; tools: Tool[] }) {
  const { width } = useWindowDimensions();
  const cols = width >= 900 ? 4 : width >= 600 ? 3 : 2;
  const basis = `${Math.floor(100 / cols) - 2}%` as `${number}%`;
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ fontFamily: fonts.display, fontSize: 15, color: colors.ink }}>{title}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {tools.map((x) => (
          <Pressable key={x.label} accessibilityRole="button" onPress={x.onPress}
            style={({ pressed }) => [{ width: basis, flexGrow: 1, minHeight: 92, borderRadius: 18, padding: 14, gap: 10, justifyContent: 'space-between',
              backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }, pressed && { opacity: 0.85, transform: [{ scale: 0.985 }] }]}>
            <View style={{ width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: BRASS, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={x.icon} size={17} color={colors.brass} />
            </View>
            <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.ink, lineHeight: 18 }} numberOfLines={3}>{x.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
