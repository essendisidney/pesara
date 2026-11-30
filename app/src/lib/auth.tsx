import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

import { supabase } from './supabase';

export type Role = 'member' | 'officer' | 'admin' | 'operations';
export type MemberStatus = 'pending_kyc' | 'under_review' | 'active' | 'suspended' | 'rejected';

export type Profile = {
  id: string;
  phone: string;
  member_no: string | null;
  full_name: string | null;
  member_type?: string | null;
  role: Role;
  status: MemberStatus;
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
      .select('id, phone, member_no, full_name, role, status, member_type')
      .eq('id', s.user.id)
      .single();
    setProfile((data as Profile | null) ?? null);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await loadProfile(data.session);
      setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      loadProfile(s);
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
      return error ? 'We could not send the code. Check the number and try again.' : null;
    },
    async verifyCode(phone, code) {
      const { error } = await supabase.auth.verifyOtp({ phone: `+${phone}`, token: code, type: 'sms' });
      return error ? 'That code is wrong or has expired.' : null;
    },
    refreshProfile,
    async signOut() {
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
