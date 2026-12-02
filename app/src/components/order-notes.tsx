// Notes on an order for staff: a typed note or a short voice note (up to 2 minutes), newest first.
// Voice recording uses the browser's recorder; where it is not available, typing still works.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Platform, Pressable, Text, TextInput, View } from 'react-native';

import { ErrorText } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Note = { id: string; body: string | null; audio_path: string | null; seconds: number | null; created_at: string; author: { full_name: string | null } | null; url?: string };

const canRecord = () => Platform.OS === 'web' && typeof window !== 'undefined' && 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia;

export function OrderNotes({ requestId }: { requestId: string }) {
  const t = useT();
  const [notes, setNotes] = useState<Note[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from('order_notes').select('id, body, audio_path, seconds, created_at, author:profiles!order_notes_author_id_fkey(full_name)')
      .eq('request_id', requestId).order('created_at', { ascending: false }).limit(20);
    const rows = (data as unknown as Note[]) ?? [];
    const paths = rows.map((r) => r.audio_path).filter(Boolean) as string[];
    if (paths.length) {
      const { data: signed } = await supabase.storage.from('voice-notes').createSignedUrls(paths, 600);
      for (const r of rows) r.url = signed?.find((s) => s.path === r.audio_path)?.signedUrl ?? undefined;
    }
    setNotes(rows);
  }, [requestId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); rec.current?.stream.getTracks().forEach((x) => x.stop()); }, []);

  async function saveText() {
    if (!text.trim()) return;
    setBusy(true); setError(null);
    const { error: e } = await supabase.rpc('add_order_note', { p_request: requestId, p_body: text, p_audio_path: null, p_seconds: null });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setText(''); load();
  }

  async function start() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      r.onstop = () => { stream.getTracks().forEach((x) => x.stop()); upload(r.mimeType || type || 'audio/webm'); };
      r.start();
      rec.current = r;
      setSecs(0); setRecording(true);
      timer.current = setInterval(() => setSecs((s) => { if (s + 1 >= 120) stop(); return s + 1; }), 1000);
    } catch {
      setError(t('Allow the microphone for this site, then try again.'));
    }
  }
  function stop() {
    if (timer.current) { clearInterval(timer.current); timer.current = null; }
    setRecording(false);
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop();
  }
  async function upload(mime: string) {
    const blob = new Blob(chunks.current, { type: mime.split(';')[0] });
    if (blob.size < 500) return;
    setBusy(true);
    const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
    const path = `${requestId}/${Date.now()}.${ext}`;
    const { error: ue } = await supabase.storage.from('voice-notes').upload(path, blob, { contentType: mime.split(';')[0] });
    if (ue) { setBusy(false); return setError(t('The recording did not upload. Check your data and try again.')); }
    const { error: e } = await supabase.rpc('add_order_note', { p_request: requestId, p_body: null, p_audio_path: path, p_seconds: Math.max(1, Math.min(120, secs || 1)) });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    load();
  }

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <TextInput value={text} onChangeText={setText} placeholder={t('Note, e.g. "anasema atalipa Ijumaa"')} placeholderTextColor="#9AA8A2" maxLength={1000}
          style={{ flex: 1, minWidth: 0, borderWidth: 1.5, borderColor: colors.line, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, color: colors.ink, backgroundColor: colors.card }} />
        <Pressable onPress={saveText} disabled={busy || !text.trim()} accessibilityRole="button"
          style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, backgroundColor: colors.green, opacity: busy || !text.trim() ? 0.5 : 1 }}>
          <Text style={{ color: '#fff', fontWeight: '800' }}>{t('Save')}</Text>
        </Pressable>
      </View>
      {canRecord() && (
        <Pressable onPress={recording ? stop : start} disabled={busy} accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12, borderRadius: 12,
            backgroundColor: recording ? colors.dangerSoft : colors.greenSoft }}>
          <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: recording ? colors.danger : colors.green }} />
          <Text style={{ fontWeight: '800', color: recording ? colors.danger : colors.green }}>
            {recording ? t('Stop and save ({s}s)', { s: secs }) : busy ? t('Saving…') : t('Record a voice note')}
          </Text>
        </Pressable>
      )}
      {error && <ErrorText>{error}</ErrorText>}
      {notes.map((n) => (
        <View key={n.id} style={{ gap: 4, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.line }}>
          <Text style={{ fontSize: 12, color: colors.muted }}>
            {`${n.author?.full_name?.split(' ')[0] ?? ''} · ${new Date(n.created_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`}
          </Text>
          {n.body && <Text style={{ color: colors.ink }}>{n.body}</Text>}
          {n.url && (Platform.OS === 'web'
            ? <audio controls preload="none" src={n.url} style={{ width: '100%' }} />
            : <Pressable onPress={() => Linking.openURL(n.url!)}><Text style={{ color: colors.green, fontWeight: '700' }}>{t('Play voice note ({s}s)', { s: n.seconds ?? 0 })}</Text></Pressable>)}
        </View>
      ))}
    </View>
  );
}
