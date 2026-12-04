import { BricolageGrotesque_600SemiBold } from '@expo-google-fonts/bricolage-grotesque/600SemiBold';
import { BricolageGrotesque_700Bold } from '@expo-google-fonts/bricolage-grotesque/700Bold';
import { Newsreader_500Medium } from '@expo-google-fonts/newsreader/500Medium';
import { useFonts } from 'expo-font';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { PrivacyShield } from '@/components/privacy';
import { Mark } from '@/components/ui';

import { AppearanceProvider, useAppearance } from '@/lib/appearance';
import { AuthProvider, useAuth } from '@/lib/auth';
import { LanguageProvider } from '@/lib/i18n';
import { LockProvider, useLock } from '@/lib/lock';
import { installErrorReporting, reportError } from '@/lib/error-report';
import { resetAppCache } from '@/lib/reset-app';

SplashScreen.preventAutoHideAsync();
installErrorReporting();

function RootNavigator() {
  const { ready, session } = useAuth();
  const lock = useLock();
  const [fontsLoaded, fontError] = useFonts({ BricolageGrotesque_600SemiBold, BricolageGrotesque_700Bold, Newsreader_500Medium });
  // Never hold the app back for the serif font: after a moment, show it with the fallback font.
  const [fontWait, setFontWait] = useState(true);
  useEffect(() => { const id = setTimeout(() => setFontWait(false), 700); return () => clearTimeout(id); }, []);
  const loaded = ready && lock.ready && (fontsLoaded || !!fontError || !fontWait);

  useEffect(() => {
    if (loaded) SplashScreen.hideAsync();
  }, [loaded]);
  // If opening takes over 10 seconds, offer a way out instead of leaving the member on the logo.
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (loaded) return;
    const id = setTimeout(() => {
      setStuck(true);
      const waiting = [!ready && 'sign-in', !lock.ready && 'lock', !(fontsLoaded || fontError) && 'fonts'].filter(Boolean).join(', ');
      reportError('hang', `Opening took over 10s, waiting on: ${waiting || 'unknown'}`);
    }, 10000);
    return () => clearTimeout(id);
  }, [loaded]);

  // Step 2: the app's own opening screen (identical to the page shell) stays on top until everything is
  // ready, then fades away over the first screen instead of cutting to it.
  const fade = useRef(new Animated.Value(1)).current;
  const [launchGone, setLaunchGone] = useState(false);
  useEffect(() => {
    if (!loaded) return;
    const id = setTimeout(() => Animated.timing(fade, { toValue: 0, duration: 420, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web' })
      .start(() => setLaunchGone(true)), 120);
    return () => clearTimeout(id);
  }, [loaded, fade]);
  // Step 4: after the PIN or fingerprint, the dark lock screen dissolves into the app instead of cutting.
  const veil = useRef(new Animated.Value(0)).current;
  const [veilOn, setVeilOn] = useState(false);
  const wasLocked = useRef(lock.locked);
  useEffect(() => {
    if (wasLocked.current && !lock.locked && !!session) {
      veil.setValue(1); setVeilOn(true);
      Animated.timing(veil, { toValue: 0, duration: 380, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web' })
        .start(() => setVeilOn(false));
    }
    wasLocked.current = lock.locked;
  }, [lock.locked, session, veil]);
  const launch = !launchGone && (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: fade }]}><Launch /></Animated.View>
  );
  if (!loaded) return <Launch stuck={stuck} />;
  const signedIn = !!session;

  return (
    <View style={{ flex: 1 }}>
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
    {veilOn && <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: veil, backgroundColor: '#0C3D38' }]} />}
    {launch}
    </View>
  );
}

function Launch({ stuck = false }: { stuck?: boolean }) {
  return (
    <View style={{ flex: 1, backgroundColor: '#0C3D38', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
      <Mark size={72} />
      <Text style={{ color: '#F8F6EF', fontWeight: '700', letterSpacing: 5, fontSize: 13 }}>PESARA</Text>
      {stuck && (
        <View style={{ marginTop: 28, alignItems: 'center', gap: 12, paddingHorizontal: 32 }}>
          <Text style={{ color: '#E6EFEB', fontSize: 14, textAlign: 'center' }}>Pesara is taking longer than usual to open. Check your connection, then try again.</Text>
          <Pressable accessibilityRole="button" onPress={() => (Platform.OS === 'web' ? window.location.reload() : undefined)}
            style={{ backgroundColor: '#C8F169', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 28 }}>
            <Text style={{ color: '#0C3D38', fontWeight: '700', fontSize: 15 }}>Try again</Text>
          </Pressable>
          {Platform.OS === 'web' && (
            <Pressable accessibilityRole="button" onPress={() => resetAppCache()} style={{ paddingVertical: 8 }}>
              <Text style={{ color: '#C8F169', fontSize: 13, textDecorationLine: 'underline' }}>Still stuck? Refresh the app on this phone</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

function ThemedStatusBar() {
  const { mode } = useAppearance();
  return <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />;
}

// If a screen crashes, show a calm way back instead of a blank page, and tell staff where it happened.
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const sent = useRef(false);
  // A screen from an older version of the app that is no longer on the server: reload once to get the new version.
  const stale = Platform.OS === 'web' && /Loading module|AsyncRequireError|dynamically imported module|ChunkLoadError/i.test(String(error?.message ?? error));
  useEffect(() => {
    if (stale) {
      let last = 0;
      try { last = Number(sessionStorage.getItem('pesara-reload') || 0); } catch {}
      if (Date.now() - last > 60000) {
        try { sessionStorage.setItem('pesara-reload', String(Date.now())); } catch {}
        window.location.reload();
        return;
      }
    }
    if (!sent.current) { sent.current = true; reportError('crash', error); }
  }, [error, stale]);
  return (
    <View style={{ flex: 1, backgroundColor: '#0C3D38', alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 32 }}>
      <Mark size={64} />
      <Text style={{ color: '#E6EFEB', fontSize: 17, fontWeight: '600', textAlign: 'center' }}>Something went wrong on this screen</Text>
      <Text style={{ color: '#E6EFEB', fontSize: 14, textAlign: 'center', opacity: 0.8 }}>Your money and records are safe. Pesara has been told about this.</Text>
      <Pressable accessibilityRole="button" onPress={() => retry()} style={{ backgroundColor: '#C8F169', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 28, marginTop: 8 }}>
        <Text style={{ color: '#0C3D38', fontWeight: '700', fontSize: 15 }}>Try again</Text>
      </Pressable>
      {Platform.OS === 'web' && (
        <Pressable accessibilityRole="button" onPress={() => window.location.assign('/')} style={{ paddingVertical: 8 }}>
          <Text style={{ color: '#C8F169', fontSize: 13, textDecorationLine: 'underline' }}>Go to the home screen</Text>
        </Pressable>
      )}
    </View>
  );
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
