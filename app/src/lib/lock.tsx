import * as LocalAuthentication from 'expo-local-authentication';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { useAuth } from './auth';
import { checkPin, clearPin, hasPin, savePin } from './pin';

// Lock the app again after it has been in the background this long.
const RELOCK_AFTER_MS = 2 * 60 * 1000;

type LockState = {
  ready: boolean;
  pinSet: boolean;
  locked: boolean;
  biometricAvailable: boolean;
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
  const backgroundedAt = useRef<number | null>(null);

  useEffect(() => {
    (async () => {
      setPinSet(await hasPin());
      try {
        setBiometricAvailable((await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync()));
      } catch {
        setBiometricAvailable(false); // e.g. in a web browser
      }
      setReady(true);
    })();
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
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock Pesara', cancelLabel: 'Use PIN' });
    if (r.success) setLocked(false);
    return r.success;
  }, [biometricAvailable]);

  const value: LockState = {
    ready,
    pinSet,
    locked,
    biometricAvailable,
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
