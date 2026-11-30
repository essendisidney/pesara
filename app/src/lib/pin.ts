import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

export { isValidPin } from './pin-rules';

// The PIN never leaves the phone. We keep a salted hash in the phone's secure storage
// and use it to unlock the saved login, the way banking apps do.
const KEY_HASH = 'pesara.pin.hash';
const KEY_SALT = 'pesara.pin.salt';
const KEY_FAILS = 'pesara.pin.fails';
export const MAX_ATTEMPTS = 5;

async function hash(pin: string, salt: string) {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);
}

export async function hasPin(): Promise<boolean> {
  return (await SecureStore.getItemAsync(KEY_HASH)) != null;
}

export async function savePin(pin: string): Promise<void> {
  const salt = Crypto.randomUUID();
  await SecureStore.setItemAsync(KEY_SALT, salt);
  await SecureStore.setItemAsync(KEY_HASH, await hash(pin, salt));
  await SecureStore.setItemAsync(KEY_FAILS, '0');
}

// Returns attempts left after this try (MAX_ATTEMPTS on success, 0 means locked out).
export async function checkPin(pin: string): Promise<{ ok: boolean; left: number }> {
  const [stored, salt, fails] = await Promise.all([
    SecureStore.getItemAsync(KEY_HASH),
    SecureStore.getItemAsync(KEY_SALT),
    SecureStore.getItemAsync(KEY_FAILS),
  ]);
  if (!stored || !salt) return { ok: false, left: 0 };
  if ((await hash(pin, salt)) === stored) {
    await SecureStore.setItemAsync(KEY_FAILS, '0');
    return { ok: true, left: MAX_ATTEMPTS };
  }
  const n = Number(fails ?? 0) + 1;
  await SecureStore.setItemAsync(KEY_FAILS, String(n));
  return { ok: false, left: Math.max(0, MAX_ATTEMPTS - n) };
}

export async function clearPin(): Promise<void> {
  await Promise.all([KEY_HASH, KEY_SALT, KEY_FAILS].map((k) => SecureStore.deleteItemAsync(k)));
}
