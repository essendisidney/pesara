// Fingerprint / face unlock in the phone's browser, using the phone's own screen lock (WebAuthn,
// platform authenticator). The fingerprint never leaves the phone and Pesara never sees it: the phone
// only confirms "the owner just touched the sensor". Like the PIN, this unlocks the app on this
// device; signing in to a new phone still needs the SMS code.
const KEY = 'pesara.bio.v1';

type Saved = { userId: string; credentialId: string };

const toB64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};
const challenge = () => crypto.getRandomValues(new Uint8Array(32));

function saved(): Saved | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

export async function webFingerprintSupported(): Promise<boolean> {
  try {
    return typeof window !== 'undefined' && !!window.PublicKeyCredential
      && (await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

export function webFingerprintEnrolled(userId: string | undefined): boolean {
  const s = saved();
  return !!s && !!userId && s.userId === userId;
}

export async function enrollWebFingerprint(userId: string, label: string): Promise<boolean> {
  try {
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: challenge(),
        rp: { name: 'Pesara', id: window.location.hostname },
        user: { id: new TextEncoder().encode(userId), name: label, displayName: label },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;
    if (!cred) return false;
    window.localStorage.setItem(KEY, JSON.stringify({ userId, credentialId: toB64(cred.rawId) } satisfies Saved));
    return true;
  } catch {
    return false;
  }
}

// Only one fingerprint request can be open at a time. A prompt started without a tap can sit waiting
// with nothing on screen, so a new request always cancels the old one instead of failing behind it.
let pending: AbortController | null = null;

export async function verifyWebFingerprint(): Promise<boolean> {
  const s = saved();
  if (!s) return false;
  pending?.abort();
  const ctrl = new AbortController();
  pending = ctrl;
  try {
    const got = await navigator.credentials.get({
      signal: ctrl.signal,
      publicKey: {
        challenge: challenge(),
        allowCredentials: [{ type: 'public-key', id: fromB64(s.credentialId), transports: ['internal'] }],
        userVerification: 'required',
        timeout: 30000,
      },
    });
    return !!got;
  } catch {
    return false;
  } finally {
    if (pending === ctrl) pending = null;
  }
}

export function forgetWebFingerprint() {
  try { window.localStorage.removeItem(KEY); } catch { /* nothing to remove */ }
}
