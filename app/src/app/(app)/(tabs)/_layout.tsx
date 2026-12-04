import { Ionicons } from '@expo/vector-icons';
import { Redirect, Tabs } from 'expo-router';
import { Platform, View, type ColorValue } from 'react-native';

import { colors } from '@/theme';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';

type Icon = React.ComponentProps<typeof Ionicons>['name'];
const tab = (title: string, icon: Icon, iconOn: Icon) => ({
  title,
  tabBarIcon: ({ color, focused }: { color: ColorValue; focused: boolean }) => (
    <View style={{ width: 44, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? colors.yellow : 'transparent' }}>
      <Ionicons name={focused ? iconOn : icon} size={21} color={color as string} />
    </View>
  ),
});

export default function TabsLayout() {
  const t = useT();
  const { profile } = useAuth();
  // Investors have their own read-only home; the member tabs are not for them.
  if (profile?.role === 'investor') return <Redirect href="/investor" />;
  const officer = profile?.role === 'officer';
  const staff = profile?.role === 'admin' || profile?.role === 'operations';
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // Switching tabs cross-fades quickly instead of cutting.
        animation: 'fade',
        transitionSpec: { animation: 'timing', config: { duration: 160 } },
        tabBarActiveTintColor: colors.green,
        tabBarInactiveTintColor: '#7E8E88',
        // A floating frosted-glass pill, lifted off the bottom edge; the open tab sits in a lime bubble.
        tabBarStyle: {
          position: 'absolute', left: 16, right: 16, bottom: 16, height: 70, paddingTop: 9, paddingBottom: 9,
          // On the web the glass follows day/night: the card colour, mostly see-through.
          borderRadius: 35, backgroundColor: Platform.OS === 'web' ? 'color-mix(in srgb, var(--c-card) 72%, transparent)' : 'rgba(255,255,255,0.72)',
          borderTopWidth: 1, borderWidth: 1, borderColor: Platform.OS === 'web' ? 'color-mix(in srgb, var(--c-card) 90%, transparent)' : 'rgba(255,255,255,0.9)',
          borderTopColor: Platform.OS === 'web' ? 'color-mix(in srgb, var(--c-card) 90%, transparent)' : 'rgba(255,255,255,0.9)',
          shadowColor: '#061F1C', shadowOpacity: 0.18, shadowRadius: 28, shadowOffset: { width: 0, height: 12 }, elevation: 8,
          ...(Platform.OS === 'web' ? { backdropFilter: 'blur(24px) saturate(160%)', WebkitBackdropFilter: 'blur(24px) saturate(160%)' } : {}),
        } as object,
        tabBarItemStyle: { borderRadius: 18 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
      }}>
      <Tabs.Screen name="index" options={tab(t('Home'), 'home-outline', 'home')} />
      {/* Field officers: Home, Clients, Profile. Staff: Home, Members, Profile. Members: Home, Finance, Activity, Profile. */}
      <Tabs.Screen name="clients" options={{ ...tab(t('Clients'), 'people-outline', 'people'), href: officer ? undefined : null }} />
      <Tabs.Screen name="members" options={{ ...tab(t('Members'), 'people-outline', 'people'), href: staff ? undefined : null }} />
      <Tabs.Screen name="finance" options={{ ...tab(t('Finance'), 'wallet-outline', 'wallet'), href: officer || staff ? null : undefined }} />
      <Tabs.Screen name="activity" options={{ ...tab(t('Activity'), 'receipt-outline', 'receipt'), href: officer || staff ? null : undefined }} />
      <Tabs.Screen name="profile" options={tab(t('Profile'), 'person-circle-outline', 'person-circle')} />
    </Tabs>
  );
}
