import * as LocalAuthentication from 'expo-local-authentication';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { useAuth } from './auth';
import { within } from './reset-app';
import { checkPin, clearPin, hasPin, savePin } from './pin';
import { enrollWebFingerprint, forgetWebFingerprint, verifyWebFingerprint, webFingerprintEnrolled, webFingerprintSupported } from './webauthn';

const web = Platform.OS === 'web';

// Lock the app again after it has been in the background this long.
const RELOCK_AFTER_MS = 2 * 60 * 1000;

type LockState = {
  ready: boolean;
  pinSet: boolean;
  locked: boolean;
  biometricAvailable: boolean;
  /** The phone can do fingerprint/face but it is not switched on for Pesara yet (browser only). */
  canEnableFingerprint: boolean;
  enableFingerprint: () => Promise<boolean>;
  disableFingerprint: () => void;
  createPin: (pin: string) => Promise<void>;
  unlockWithPin: (pin: string) => Promise<{ ok: boolean; left: number }>;
  unlockWithBiometrics: () => Promise<boolean>;
  forgetPinAndSignOut: () => Promise<void>;
};

const LockContext = createContext<LockState | null>(null);

export function LockProvider({ children }: { children: ReactNode }) {
  const { session, signOut } = useAuth();
  const [ready, setReady] = useState(false);
  const [pinSet, setPinSet] = useState(false);
  const [locked, setLocked] = useState(true);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [webSupported, setWebSupported] = useState(false);
  const [webEnrolled, setWebEnrolled] = useState(false);
  const backgroundedAt = useRef<number | null>(null);

  useEffect(() => {
    (async () => {
      // Never let a slow or failing check keep the app on its opening screen.
      setPinSet(await within(hasPin(), 5000, false));
      if (web) {
        setWebSupported(await within(webFingerprintSupported(), 2000, false));
      } else {
        try {
          setBiometricAvailable((await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync()));
        } catch {
          setBiometricAvailable(false);
        }
      }
      setReady(true);
    })();
  }, []);

  // In the browser, fingerprint is switched on per phone and per member.
  useEffect(() => {
    if (!web) return;
    const on = webSupported && webFingerprintEnrolled(session?.user.id);
    setWebEnrolled(on);
    setBiometricAvailable(on);
  }, [webSupported, session]);

  const enableFingerprint = useCallback(async () => {
    if (!web || !session) return false;
    const label = session.user.phone ? `+${session.user.phone.replace(/^\+/, '')}` : 'Pesara member';
    const ok = await enrollWebFingerprint(session.user.id, label);
    if (ok) { setWebEnrolled(true); setBiometricAvailable(true); }
    return ok;
  }, [session]);

  const disableFingerprint = useCallback(() => {
    forgetWebFingerprint();
    setWebEnrolled(false);
    if (web) setBiometricAvailable(false);
  }, []);

  // Signing out (or a new sign-in) always starts locked.
  useEffect(() => {
    if (!session) setLocked(true);
  }, [session]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') backgroundedAt.current = Date.now();
      if (state === 'active' && backgroundedAt.current && Date.now() - backgroundedAt.current > RELOCK_AFTER_MS) {
        setLocked(true);
      }
      if (state === 'active') backgroundedAt.current = null;
    });
    return () => sub.remove();
  }, []);

  const forgetPinAndSignOut = useCallback(async () => {
    forgetWebFingerprint();
    await clearPin();
    setPinSet(false);
    setLocked(true);
    await signOut();
  }, [signOut]);

  const createPin = useCallback(async (pin: string) => {
    await savePin(pin);
    setPinSet(true);
    setLocked(false);
  }, []);

  const unlockWithPin = useCallback(async (pin: string) => {
    const result = await checkPin(pin);
    if (result.ok) setLocked(false);
    else if (result.left === 0) await forgetPinAndSignOut();
    return result;
  }, [forgetPinAndSignOut]);

  const unlockWithBiometrics = useCallback(async () => {
    if (!biometricAvailable) return false;
    if (web) {
      const ok = await verifyWebFingerprint();
      if (ok) setLocked(false);
      return ok;
    }
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock Pesara', cancelLabel: 'Use PIN' });
    if (r.success) setLocked(false);
    return r.success;
  }, [biometricAvailable]);

  const value: LockState = {
    ready,
    pinSet,
    locked,
    biometricAvailable,
    canEnableFingerprint: web && webSupported && !webEnrolled,
    enableFingerprint,
    disableFingerprint,
    createPin,
    unlockWithPin,
    unlockWithBiometrics,
    forgetPinAndSignOut,
  };

  return <LockContext.Provider value={value}>{children}</LockContext.Provider>;
}

export function useLock(): LockState {
  const ctx = useContext(LockContext);
  if (!ctx) throw new Error('useLock must be used inside LockProvider');
  return ctx;
}
