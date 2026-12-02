// Officer outbox: when there is no signal, New client and Send collections are saved on the phone and
// sent automatically when the connection comes back (or when the officer taps Send now).
// Kept in AsyncStorage (localStorage on the web) so it survives closing the app.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { alreadyDone, isNetworkError } from './outbox-rules';
import { supabase } from './supabase';

export { isNetworkError };

export type OutboxRpc = 'officer_new_client' | 'submit_collection';
export type OutboxJob = { id: string; rpc: OutboxRpc; args: Record<string, unknown>; label: string; createdAt: string; attempts: number; error?: string };

const KEY = 'pesara.outbox.v1';
let jobs: OutboxJob[] = [];
let loaded = false;
let flushing = false;
const listeners = new Set<(j: OutboxJob[]) => void>();

async function load() {
  if (loaded) return;
  try { jobs = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]') as OutboxJob[]; } catch { jobs = []; }
  loaded = true;
}
async function save() {
  await AsyncStorage.setItem(KEY, JSON.stringify(jobs)).catch(() => undefined);
  listeners.forEach((l) => l([...jobs]));
}

const offlineNow = () => Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false;

/** Call the server now, or keep the job on the phone if there is no connection. */
export async function callOrQueue(rpc: OutboxRpc, args: Record<string, unknown>, label: string):
  Promise<{ queued: true } | { queued: false; data: unknown; error: { message: string } | null }> {
  await load();
  // attempted: the request may have reached Pesara before the connection dropped.
  const queue = async (attempted = false) => {
    jobs.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, rpc, args, label, createdAt: new Date().toISOString(), attempts: attempted ? 1 : 0 });
    await save();
    return { queued: true as const };
  };
  if (offlineNow()) return queue();
  const { data, error } = await supabase.rpc(rpc, args);
  if (error && isNetworkError(error)) return queue(true);
  return { queued: false, data, error: error ? { message: error.message } : null };
}

/** Send whatever is waiting, oldest first. Stops at the first connection problem. */
export async function flushOutbox(): Promise<void> {
  await load();
  if (flushing || jobs.length === 0 || offlineNow()) return;
  flushing = true;
  try {
    for (const job of [...jobs]) {
      const { error } = await supabase.rpc(job.rpc, job.args);
      if (error && isNetworkError(error)) { job.attempts += 1; await save(); break; }
      if (error && !alreadyDone(job.rpc, job.attempts, error.message)) {
        job.attempts += 1;
        job.error = error.message.replace(/^ERROR:\s*/, '');
        await save();
        continue;
      }
      jobs = jobs.filter((j) => j.id !== job.id);
      await save();
    }
  } finally {
    flushing = false;
  }
}

export async function removeFromOutbox(id: string) {
  await load();
  jobs = jobs.filter((j) => j.id !== id);
  await save();
}

/** Waiting jobs, kept fresh; also sends them when the phone comes back online or the app is reopened. */
export function useOutbox(): OutboxJob[] {
  const [list, setList] = useState<OutboxJob[]>([]);
  useEffect(() => {
    let alive = true;
    load().then(() => { if (alive) setList([...jobs]); flushOutbox(); });
    const l = (j: OutboxJob[]) => alive && setList(j);
    listeners.add(l);
    const online = () => flushOutbox();
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.addEventListener('online', online);
    const app = AppState.addEventListener('change', (s) => { if (s === 'active') flushOutbox(); });
    const timer = setInterval(() => { if (jobs.length) flushOutbox(); }, 60000);
    return () => {
      alive = false;
      listeners.delete(l);
      if (Platform.OS === 'web' && typeof window !== 'undefined') window.removeEventListener('online', online);
      app.remove();
      clearInterval(timer);
    };
  }, []);
  return list;
}
