// Traffic-light rules for the admin scorecard. Kept free of React so they can be unit tested.
export type Light = 'good' | 'warn' | 'bad' | 'none';

/** Part as a percent of whole, or null when there is nothing to measure yet. */
export function ratio(part: number, whole: number): number | null {
  return whole > 0 ? (Number(part) / Number(whole)) * 100 : null;
}
/** Lower is better: at or under `good` is on target, at or under `warn` is watch, above is act. */
export function lowIsGood(v: number | null, good: number, warn: number): Light {
  return v == null ? 'none' : v <= good ? 'good' : v <= warn ? 'warn' : 'bad';
}
/** Higher is better: at or over `good` is on target, at or over `warn` is watch, below is act. */
export function highIsGood(v: number | null, good: number, warn: number): Light {
  return v == null ? 'none' : v >= good ? 'good' : v >= warn ? 'warn' : 'bad';
}
