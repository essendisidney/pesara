import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

import { deleteItemAsync, getItemAsync, setItemAsync } from './store';
import { supabase } from './supabase';

// The last profile seen on this device, so the app can open at once and refresh it in the background.
const PROFILE_KEY = 'pesara.profile.v1';

// The session Supabase saved in this browser, read straight from storage without the network.
function savedSession(): Session | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const ref = new URL(process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').hostname.split('.')[0];
    const raw = localStorage.getItem(`sb-${ref}-auth-token`);
    const s = raw ? (JSON.parse(raw) as Session) : null;
    return s?.user?.id ? s : null;
  } catch {
    return null;
  }
}

export type Role = 'member' | 'officer' | 'admin' | 'operations' | 'investor';
export type MemberStatus = 'pending_kyc' | 'under_review' | 'active' | 'suspended' | 'rejected';

export type Profile = {
  id: string;
  phone: string;
  member_no: string | null;
  full_name: string | null;
  member_type?: string | null;
  role: Role;
  status: MemberStatus;
  language?: 'en' | 'sw';
  // Approved members entered by hand may still need their ID number, photos and consent.
  needs_details?: boolean;
};

type AuthState = {
  ready: boolean;
  session: Session | null;
  profile: Profile | null;
  sendCode: (phone: string) => Promise<string | null>;
  verifyCode: (phone: string, code: string) => Promise<string | null>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) return setProfile(null);
    const { data } = await supabase
      .from('profiles')
      .select('id, phone, member_no, full_name, role, status, member_type, language, national_id, date_of_birth, id_front_path, id_back_path, selfie_path, consent_at')
      .eq('id', s.user.id)
      .single();
    if (data) {
      const d = data as Record<string, unknown>;
      const p: Profile = {
        id: d.id as string, phone: d.phone as string, member_no: d.member_no as string | null, full_name: d.full_name as string | null,
        member_type: d.member_type as string | null, role: d.role as Role, status: d.status as MemberStatus, language: d.language as Profile['language'],
        needs_details: d.role === 'member' && (d.status === 'active' || d.status === 'under_review')
          && ['national_id', 'date_of_birth', 'id_front_path', 'id_back_path', 'selfie_path', 'consent_at'].some((k) => d[k] == null),
      };
      setProfile(p);
      setItemAsync(PROFILE_KEY, JSON.stringify(p)).catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    // Open straight away with the session and the profile this device saw last time; fetch the fresh
    // profile in the background instead of making the member wait for the network.
    // getSession() refreshes an expired token over the network first. On a weak connection that can
    // take a long time, so after 4 seconds open with the session saved on this phone and let the
    // refresh finish in the background.
    let opened = false;
    const open = async (s: Session | null) => {
      setSession(s);
      if (s) {
        try {
          const cached = await getItemAsync(PROFILE_KEY);
          const p = cached ? (JSON.parse(cached) as Profile) : null;
          if (p && p.id === s.user.id) setProfile(p);
        } catch { /* ignore a bad cache */ }
      }
      opened = true;
      setReady(true);
    };
    const slow = setTimeout(() => { if (!opened) open(savedSession()); }, 4000);
    supabase.auth.getSession()
      .then(async ({ data }) => {
        clearTimeout(slow);
        if (!opened) await open(data.session); else setSession(data.session);
        loadProfile(data.session);
      })
      .catch(() => { clearTimeout(slow); if (!opened) open(savedSession()); });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'INITIAL_SESSION') return;
      setSession(s);
      if (!s) { setProfile(null); deleteItemAsync(PROFILE_KEY).catch(() => undefined); return; }
      if (event === 'SIGNED_IN' || event === 'USER_UPDATED') loadProfile(s);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  // Stable identity so screens can safely use it in effect dependencies.
  const refreshProfile = useCallback(() => loadProfile(session), [loadProfile, session]);

  const value: AuthState = {
    ready,
    session,
    profile,
    // Both return an error message, or null on success.
    async sendCode(phone) {
      const { error } = await supabase.auth.signInWithOtp({ phone: `+${phone}` });
      if (!error) return null;
      // A number Pesara has not registered is refused by the database before any SMS goes out.
      if (/database error saving new user|PESARA_INVITE_ONLY/i.test(error.message)) {
        // Flag the number to staff (Unknown numbers trying to sign in).
        supabase.rpc('log_refused_signin', { p_phone: phone }).then(() => undefined, () => undefined);
        return 'This number is not registered with Pesara. Joining is by invitation: a Pesara field officer registers you first.';
      }
      return 'We could not send the code. Check the number and try again.';
    },
    async verifyCode(phone, code) {
      const { error } = await supabase.auth.verifyOtp({ phone: `+${phone}`, token: code, type: 'sms' });
      return error ? 'That code is wrong or has expired.' : null;
    },
    refreshProfile,
    async signOut() {
      await deleteItemAsync(PROFILE_KEY).catch(() => undefined);
      await supabase.auth.signOut();
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
