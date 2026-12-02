import { Platform } from 'react-native';

// Throws away this phone's saved copy of the app (service worker and its cache) and opens it fresh.
// The member stays signed in and keeps their PIN: those live in local storage, which is left alone.
export async function resetAppCache() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) ?? [];
    await Promise.all(regs.map((r) => r.unregister()));
  } catch { /* carry on */ }
  try {
    const keys = (await caches?.keys?.()) ?? [];
    await Promise.all(keys.map((k) => caches.delete(k)));
  } catch { /* carry on */ }
  window.location.reload();
}

// Resolves with the promise's value, or with `fallback` if it has not settled within `ms`.
export function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const id = setTimeout(() => resolve(fallback), ms);
    p.then((v) => { clearTimeout(id); resolve(v); }, () => { clearTimeout(id); resolve(fallback); });
  });
}
