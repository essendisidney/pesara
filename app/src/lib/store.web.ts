// In the browser there is no keychain, so the web app keeps these in localStorage.
// The PIN is only ever stored as a salted hash, never the PIN itself.
const ls = () => (typeof window === 'undefined' ? null : window.localStorage);

export async function getItemAsync(key: string): Promise<string | null> {
  return ls()?.getItem(key) ?? null;
}
export async function setItemAsync(key: string, value: string): Promise<void> {
  ls()?.setItem(key, value);
}
export async function deleteItemAsync(key: string): Promise<void> {
  ls()?.removeItem(key);
}
