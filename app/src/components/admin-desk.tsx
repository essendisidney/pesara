// Admin on a laptop or tablet: a dark emerald sidebar with counts, and the page beside it.
// On a phone the same pages sit under the usual tab strip.
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { H } from '@/components/premium';
import { PullScrollView } from '@/components/refresh';
import { Mark } from '@/components/ui';
import { usePayTo } from '@/lib/pay-to';
import { colors, fonts } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];
const ICONS: Record<string, IconName> = {
  overview: 'home-outline', payments: 'cash-outline', stock: 'cube-outline', members: 'people-outline', performance: 'stats-chart-outline',
  investors: 'briefcase-outline', staff: 'id-card-outline', more: 'ellipsis-horizontal', officers: 'walk-outline', complaints: 'chatbubbles-outline',
  enquiries: 'help-circle-outline', security: 'shield-checkmark-outline',
};

export function AdminDesk<T extends string>({ tabs, value, onChange, name, role, onRefresh, children }: {
  tabs: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void;
  name: string; role: string; onRefresh?: () => unknown; children: ReactNode;
}) {
  const pay = usePayTo();
  const today = new Date().toLocaleDateString('en-KE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return (
    <SafeAreaView style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.paper }} edges={['top', 'left', 'right']}>
      <View accessibilityRole="menu" style={{ width: 252, backgroundColor: H.bg, paddingVertical: 24, paddingHorizontal: 16, gap: 4, borderRightWidth: 1, borderRightColor: H.brass }}>
        <Pressable onPress={() => router.replace('/')} accessibilityRole="link" accessibilityLabel="Pesara home"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingBottom: 22 }}>
          <Mark size={38} />
          <View>
            <Text style={{ fontFamily: fonts.display, fontSize: 20, color: H.cream }}>Pesara</Text>
            <Text style={{ fontSize: 12, color: '#8FB5AA' }}>{role} · Mombasa</Text>
          </View>
        </Pressable>
        {tabs.map((t) => {
          const on = t.value === value;
          return (
            <Pressable key={t.value} accessibilityRole="menuitem" accessibilityState={{ selected: on }} onPress={() => onChange(t.value)}
              style={({ pressed }) => [{
                flexDirection: 'row', alignItems: 'center', gap: 12, height: 44, paddingHorizontal: 14, borderRadius: 12,
                backgroundColor: on ? 'rgba(248,246,239,0.10)' : pressed ? 'rgba(248,246,239,0.05)' : 'transparent',
                borderLeftWidth: 3, borderLeftColor: on ? H.gold : 'transparent',
              }]}>
              <Ionicons name={ICONS[t.value] ?? 'ellipse-outline'} size={19} color={on ? H.gold : '#8FB5AA'} />
              <Text style={{ flex: 1, fontSize: 14.5, fontWeight: '600', color: on ? '#FFFFFF' : '#B9D3CB' }}>{t.label}</Text>
              {!!t.count && (
                <View style={{ minWidth: 22, height: 22, paddingHorizontal: 7, borderRadius: 11, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: on ? H.gold : 'rgba(200,241,105,0.18)' }}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: on ? '#0B1714' : H.gold }}>{t.count}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
        <View style={{ marginTop: 'auto', padding: 14, borderRadius: 14, backgroundColor: 'rgba(248,246,239,0.06)', borderWidth: 1, borderColor: 'rgba(201,174,128,0.3)' }}>
          <Text style={{ fontSize: 12, color: '#8FB5AA' }}>Paybill {pay.paybill}</Text>
          <Text style={{ fontFamily: fonts.display, fontSize: 15, color: H.cream }}>Account {pay.account}</Text>
        </View>
      </View>
      <View style={{ flex: 1 }}>
        <PullScrollView onRefresh={onRefresh} contentContainerStyle={{ paddingHorizontal: 36, paddingTop: 28, paddingBottom: 60, gap: 16, maxWidth: 1180, width: '100%' }}>
          <View style={{ gap: 2, marginBottom: 6 }}>
            <Text style={{ fontSize: 13.5, color: colors.muted }}>{today}</Text>
            <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 30, color: colors.ink, letterSpacing: -0.6 }}>
              {greet}, {name.split(' ')[0]}
            </Text>
          </View>
          {children}
        </PullScrollView>
      </View>
    </SafeAreaView>
  );
}
