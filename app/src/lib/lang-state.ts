// The language in use right now, kept dependency-free so plain helpers (dates, money) can read it.
export type Lang = 'en' | 'sw';
let current: Lang = 'en';
export const getLang = (): Lang => current;
export const setLangState = (l: Lang) => { current = l; };
export const dateLocale = () => (current === 'sw' ? 'sw-KE' : 'en-KE');
