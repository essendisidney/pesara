import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { View, type ColorValue } from 'react-native';

import { colors } from '@/theme';

type Icon = React.ComponentProps<typeof Ionicons>['name'];
const tab = (title: string, icon: Icon, iconOn: Icon) => ({
  title,
  tabBarIcon: ({ color, focused }: { color: ColorValue; focused: boolean }) => (
    <View style={{ width: 44, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? colors.greenSoft : 'transparent' }}>
      <Ionicons name={focused ? iconOn : icon} size={21} color={color as string} />
    </View>
  ),
});

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.green,
        tabBarInactiveTintColor: '#98A6A0',
        // A floating bar with soft corners, lifted off the bottom edge.
        tabBarStyle: {
          position: 'absolute', left: 14, right: 14, bottom: 14, height: 68, paddingTop: 8, paddingBottom: 8,
          borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.96)', borderTopWidth: 0,
          shadowColor: '#0B2A24', shadowOpacity: 0.12, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 8,
        },
        tabBarItemStyle: { borderRadius: 18 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
      }}>
      <Tabs.Screen name="index" options={tab('Home', 'home-outline', 'home')} />
      <Tabs.Screen name="finance" options={tab('Finance', 'wallet-outline', 'wallet')} />
      <Tabs.Screen name="activity" options={tab('Activity', 'receipt-outline', 'receipt')} />
      <Tabs.Screen name="profile" options={tab('Profile', 'person-circle-outline', 'person-circle')} />
    </Tabs>
  );
}
