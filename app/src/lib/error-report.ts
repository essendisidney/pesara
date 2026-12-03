// Sends a short problem report when the app crashes, throws, or hangs on a phone,
// so staff can see what went wrong and where without asking the member to explain.
import { Platform } from 'react-native';

import { supabase } from './supabase';

export type ErrorKind = 'crash' | 'error' | 'hang' | 'promise';

const APP_VERSION = process.env.EXPO_PUBLIC_APP_VERSION ?? 'web';
let sentThisSession = 0;

function currentRoute(): string | null {
  if (Platform.OS === 'web' && typeof location !== 'undefined') return location.pathname;
  return null;
}

// Phone numbers and long digit runs are masked before anything leaves the phone.
function scrub(s: string | null | undefined): string | null {
  if (!s) return null;
  return s.replace(/\+?\d[\d\s-]{7,}\d/g, '[number]');
}

export function reportError(kind: ErrorKind, err: unknown, route?: string | null): void {
  try {
    if (sentThisSession >= 15) return;
    sentThisSession += 1;
    const e = err as { message?: string; stack?: string } | null;
    const message = scrub(typeof err === 'string' ? err : e?.message ?? String(err)) ?? 'Unknown problem';
    // Network drops are normal on a phone; they are not app bugs.
    if (/Failed to fetch|NetworkError|Network request failed|Load failed/i.test(message)) return;
    void supabase.rpc('report_client_error', {
      p_kind: kind,
      p_message: message,
      p_stack: scrub(e?.stack ?? null),
      p_route: route ?? currentRoute(),
      p_user_agent: Platform.OS === 'web' && typeof navigator !== 'undefined' ? navigator.userAgent : Platform.OS,
      p_app_version: APP_VERSION,
    }).then(() => undefined, () => undefined);
  } catch {
    // Reporting must never break the app.
  }
}

let installed = false;
export function installErrorReporting(): void {
  if (installed || Platform.OS !== 'web' || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (ev) => reportError('error', ev.error ?? ev.message));
  window.addEventListener('unhandledrejection', (ev) => reportError('promise', ev.reason));
}
