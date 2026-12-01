// English and Kiswahili. Screens write their English text through t(); the Kiswahili lives in
// lib/sw.ts keyed by that English. Anything not yet translated shows in English, never blank.
// The choice is kept on the phone and on the member's profile, so SMS follow it too.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { useAuth } from '@/lib/auth';
import { getItemAsync, setItemAsync } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { SW } from '@/lib/sw';

import { setLangState as setGlobalLang, type Lang } from '@/lib/lang-state';
export type { Lang };
const KEY = 'pesara.language';
type Vars = Record<string, string | number>;

let current: Lang = 'en';

function fill(text: string, vars?: Vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}
/** Translate outside React (lists built in helpers). Inside components prefer useT(). */
export function tr(en: string, vars?: Vars, lang: Lang = current) {
  return fill(lang === 'sw' ? SW[en] ?? en : en, vars);
}

type Ctx = { lang: Lang; setLang: (l: Lang) => void; t: (en: string, vars?: Vars) => string; locale: string };
const LangContext = createContext<Ctx>({ lang: 'en', setLang: () => {}, t: (en, v) => fill(en, v), locale: 'en-KE' });

export function LanguageProvider({ children }: { children: ReactNode }) {
  const { profile, session } = useAuth();
  const [lang, setLangState] = useState<Lang>('en');
  const [local, setLocal] = useState(false); // the phone's own choice wins over the profile

  useEffect(() => {
    getItemAsync(KEY).then((v) => { if (v === 'en' || v === 'sw') { setLangState(v); setLocal(true); } }).catch(() => {});
  }, []);
  useEffect(() => {
    if (!local && (profile?.language === 'sw' || profile?.language === 'en')) setLangState(profile.language);
  }, [profile?.language, local]);

  current = lang;
  setGlobalLang(lang);
  if (typeof document !== 'undefined') document.documentElement.lang = lang;

  const setLang = useCallback((l: Lang) => {
    current = l;
    setGlobalLang(l);
    setLangState(l);
    setLocal(true);
    setItemAsync(KEY, l).catch(() => {});
    if (session) supabase.rpc('set_my_language', { p_language: l }).then(() => undefined);
  }, [session]);

  const value = useMemo<Ctx>(() => ({
    lang, setLang,
    t: (en, vars) => tr(en, vars, lang),
    locale: lang === 'sw' ? 'sw-KE' : 'en-KE',
  }), [lang, setLang]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);
export const useT = () => useContext(LangContext).t;
