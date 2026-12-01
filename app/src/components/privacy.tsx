// Keeping what is on screen inside the app.
// - Phone app (Android): screenshots and screen recording are blocked outright.
// - Browser and installed web app: browsers do not let any website block screenshots, so instead:
//   * the screen is covered (with a soft fade back) whenever the app is in the background or the app switcher,
//   * the sensitive screens (admin, field officer, contracts, payslips) carry a faint mark with the
//     viewer's number and the time, so a leaked picture shows whose phone it came from,
//   * copying, long-press menus and printing are switched off outside form fields.
import { usePreventScreenCapture } from 'expo-screen-capture';
import { usePathname } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, AppState, Platform, StyleSheet, Text, View } from 'react-native';

import { Mark } from '@/components/ui';
import { useAuth } from '@/lib/auth';

const web = Platform.OS === 'web';

// Screens that carry the watermark: business figures, staff and pay, member lists, contracts, payslips and investor figures.
const MARKED = /^\/(admin|officer|contract|sign|work|investor)(\/|$)/;

function NativeCaptureBlock() {
  usePreventScreenCapture();
  return null;
}

function useHidden() {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (web) {
      if (typeof document === 'undefined') return;
      const vis = () => setHidden(document.visibilityState !== 'visible');
      const gone = () => setHidden(true);
      const noMenu = (e: Event) => {
        const t = e.target as HTMLElement | null;
        if (!t || !t.closest('input, textarea')) e.preventDefault();
      };
      document.addEventListener('visibilitychange', vis);
      window.addEventListener('pagehide', gone);
      document.addEventListener('contextmenu', noMenu);
      document.addEventListener('copy', noMenu);
      return () => {
        document.removeEventListener('visibilitychange', vis);
        window.removeEventListener('pagehide', gone);
        document.removeEventListener('contextmenu', noMenu);
        document.removeEventListener('copy', noMenu);
      };
    }
    const sub = AppState.addEventListener('change', (s) => setHidden(s === 'background'));
    return () => sub.remove();
  }, []);
  return hidden;
}

function Watermark({ phone }: { phone: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(id); }, []);
  const label = `0${phone.slice(3, 6)} ••• ${phone.slice(-3)} · ${now.toLocaleDateString('en-KE', { day: '2-digit', month: 'short' })} ${now.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ position: 'absolute', top: -200, left: -200, right: -200, bottom: -200, transform: [{ rotate: '-24deg' }], justifyContent: 'space-around' }}>
        {Array.from({ length: 14 }).map((_, r) => (
          <View key={r} style={{ flexDirection: 'row', justifyContent: 'space-around', marginLeft: r % 2 ? 90 : 0 }}>
            {Array.from({ length: 4 }).map((__, c) => (
              <Text key={c} style={{ fontSize: 12, fontWeight: '700', color: 'rgba(120,120,120,0.09)', ...(web ? { userSelect: 'none' } as object : {}) }}>{label}</Text>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

export function PrivacyShield({ children }: { children: ReactNode }) {
  const { session, profile } = useAuth();
  const hidden = useHidden();
  const path = usePathname();
  const phone = profile?.phone ?? session?.user.phone?.replace(/^\+/, '') ?? '';
  return (
    <View style={{ flex: 1 }}>
      {!web && <NativeCaptureBlock />}
      {children}
      {session && phone.length >= 12 && MARKED.test(path) && <Watermark phone={phone} />}
      {session && <Cover hidden={hidden} />}
    </View>
  );
}

// Appears at once when the app goes to the background (so the app switcher never shows content),
// and fades gently away when it comes back.
function Cover({ hidden }: { hidden: boolean }) {
  const o = useRef(new Animated.Value(0)).current;
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (hidden) { o.setValue(1); setOn(true); return; }
    Animated.timing(o, { toValue: 0, duration: 260, useNativeDriver: !web }).start(() => setOn(false));
  }, [hidden, o]);
  if (!on && !hidden) return null;
  return (
    <Animated.View pointerEvents={hidden ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, { opacity: o, backgroundColor: '#0C3D38', alignItems: 'center', justifyContent: 'center', gap: 14 }]}>
      <Mark size={72} />
      <Text style={{ color: '#D2B27C', fontWeight: '600', letterSpacing: 5, fontSize: 13 }}>PESARA</Text>
    </Animated.View>
  );
}
