// Day and night. "Auto" uses the light look from 06:00 to 18:59 and the dark look from 19:00 to 05:59
// on the phone's own clock, checking every minute. Members can also fix it to Light or Dark.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import { getItemAsync, setItemAsync } from '@/lib/store';
import { palettes } from '@/theme';

export type AppearancePref = 'auto' | 'light' | 'dark';
export type Mode = 'light' | 'dark';
const KEY = 'pesara.appearance';

export const DARK_FROM = 19;
export const LIGHT_FROM = 6;
export function modeForHour(h: number): Mode {
  return h >= DARK_FROM || h < LIGHT_FROM ? 'dark' : 'light';
}
export function resolveMode(pref: AppearancePref, now = new Date()): Mode {
  return pref === 'auto' ? modeForHour(now.getHours()) : pref;
}

function css(): string {
  const block = (p: Record<string, string>) => Object.entries(p).map(([k, v]) => `--c-${k}:${v};`).join('');
  return `:root{${block(palettes.light)}color-scheme:light}`
    + `:root[data-theme="dark"]{${block(palettes.dark)}color-scheme:dark}`
    + `html,body{background:var(--c-paper)}`;
}

function applyWeb(mode: Mode) {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  let tag = document.getElementById('pesara-theme') as HTMLStyleElement | null;
  if (!tag) {
    tag = document.createElement('style');
    tag.id = 'pesara-theme';
    tag.textContent = css();
    document.head.appendChild(tag);
  }
  document.documentElement.dataset.theme = mode;
  let meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
  if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.appendChild(meta); }
  meta.content = mode === 'dark' ? palettes.dark.paper : palettes.light.paper;
}

// Apply the stored choice before the first paint so the app never flashes the wrong colours.
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  let pref: AppearancePref = 'auto';
  try { pref = (window.localStorage.getItem(KEY) as AppearancePref) || 'auto'; } catch { /* storage blocked */ }
  applyWeb(resolveMode(pref));
}

type Ctx = { pref: AppearancePref; mode: Mode; setPref: (p: AppearancePref) => void };
const AppearanceContext = createContext<Ctx>({ pref: 'auto', mode: 'light', setPref: () => {} });

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<AppearancePref>('auto');
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    getItemAsync(KEY).then((v) => { if (v === 'auto' || v === 'light' || v === 'dark') setPrefState(v); }).catch(() => {});
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  const mode = resolveMode(pref, now);
  useEffect(() => { applyWeb(mode); }, [mode]);

  const value = useMemo<Ctx>(() => ({
    pref, mode,
    setPref: (p) => { setPrefState(p); setItemAsync(KEY, p).catch(() => {}); },
  }), [pref, mode]);
  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export const useAppearance = () => useContext(AppearanceContext);
