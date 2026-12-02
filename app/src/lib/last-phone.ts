// The number last used to sign in on this device, so returning members don't type it again.
import { deleteItemAsync, getItemAsync, setItemAsync } from './store';

const KEY = 'pesara.lastPhone.v1';
export const getLastPhone = () => getItemAsync(KEY).catch(() => null);
export const setLastPhone = (p: string) => setItemAsync(KEY, p).catch(() => undefined);
export const clearLastPhone = () => deleteItemAsync(KEY).catch(() => undefined);
