import { BricolageGrotesque_600SemiBold } from '@expo-google-fonts/bricolage-grotesque/600SemiBold';
import { BricolageGrotesque_700Bold } from '@expo-google-fonts/bricolage-grotesque/700Bold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { PrivacyShield } from '@/components/privacy';
import { Mark } from '@/components/ui';

import { AppearanceProvider, useAppearance } from '@/lib/appearance';
import { AuthProvider, useAuth } from '@/lib/auth';
import { LanguageProvider } from '@/lib/i18n';
import { LockProvider, useLock } from '@/lib/lock';

SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { ready, session } = useAuth();
  const lock = useLock();
  const [fontsLoaded, fontError] = useFonts({ BricolageGrotesque_600SemiBold, BricolageGrotesque_700Bold });
  // Never hold the app back for the serif font: after a moment, show it with the fallback font.
  const [fontWait, setFontWait] = useState(true);
  useEffect(() => { const id = setTimeout(() => setFontWait(false), 700); return () => clearTimeout(id); }, []);
  const loaded = ready && lock.ready && (fontsLoaded || !!fontError || !fontWait);

  useEffect(() => {
    if (loaded) SplashScreen.hideAsync();
  }, [loaded]);

  // Step 2: the app's own opening screen, the same as the page shell, until sign-in, PIN and fonts are ready.
  if (!loaded) return <Launch />;
  const signedIn = !!session;

  return (
    <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
      {/* Guarantors sign from an SMS link, with or without an account */}
      <Stack.Screen name="sign/[token]" />
      {/* 1. Not signed in: phone number and SMS code */}
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="index" />
        <Stack.Screen name="sign-in" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="verify" options={{ animation: 'slide_from_right' }} />
      </Stack.Protected>
      {/* 2. Signed in for the first time on this phone: choose a PIN */}
      <Stack.Protected guard={signedIn && !lock.pinSet}>
        <Stack.Screen name="create-pin" />
      </Stack.Protected>
      {/* 3. Every time the app opens: enter PIN or use fingerprint */}
      <Stack.Protected guard={signedIn && lock.pinSet && lock.locked}>
        <Stack.Screen name="unlock" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && lock.pinSet && !lock.locked}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
    </Stack>
  );
}

function Launch() {
  return (
    <View style={{ flex: 1, backgroundColor: '#0C3D38', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
      <Mark size={72} />
      <Text style={{ color: '#D2B27C', fontWeight: '600', letterSpacing: 5, fontSize: 13 }}>PESARA</Text>
    </View>
  );
}

function ThemedStatusBar() {
  const { mode } = useAppearance();
  return <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />;
}

export default function RootLayout() {
  return (
    <AppearanceProvider>
      <AuthProvider>
        <LanguageProvider>
          <LockProvider>
            <ThemedStatusBar />
            <PrivacyShield>
              <RootNavigator />
            </PrivacyShield>
          </LockProvider>
        </LanguageProvider>
      </AuthProvider>
    </AppearanceProvider>
  );
}
