import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Card, Pill } from '@/components/ui';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Problem = { id: number; created_at: string; kind: 'crash' | 'error' | 'hang' | 'promise'; message: string; stack: string | null;
  route: string | null; user_agent: string | null; app_version: string | null; member_name: string | null; member_phone: string | null };

const KIND: Record<Problem['kind'], string> = { crash: 'Screen crashed', error: 'Error', hang: 'Slow to open', promise: 'Error' };

function device(ua: string | null): string {
  if (!ua) return '';
  const android = ua.match(/Android [\d.]+/)?.[0];
  if (android) return android;
  if (/iPhone|iPad/.test(ua)) return 'iPhone';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Mac OS/.test(ua)) return 'Mac';
  return '';
}

function when(iso: string): string {
  return new Date(iso).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// Problems phones reported in the last 7 days. Hidden when there are none.
export function AppProblems() {
  const [rows, setRows] = useState<Problem[] | null>(null);
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<number | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.rpc('admin_client_errors', { p_days: 7 });
    setRows((data as Problem[]) ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!rows || rows.length === 0) return null;
  const people = new Set(rows.map((r) => r.member_phone ?? 'signed-out')).size;
  return (
    <Card style={{ borderLeftWidth: 3, borderLeftColor: colors.brass }}>
      <Pressable accessibilityRole="button" onPress={() => setOpen((o) => !o)} style={{ gap: 4 }}>
        <Text style={{ fontSize: 17, fontWeight: '800', color: colors.ink }}>App problems this week ({rows.length})</Text>
        <Body muted>{`Reported automatically by ${people} phone${people === 1 ? '' : 's'}. ${open ? 'Tap to hide.' : 'Tap to see them.'}`}</Body>
      </Pressable>
      {open && rows.slice(0, 40).map((r) => (
        <Pressable key={r.id} onPress={() => setDetail(detail === r.id ? null : r.id)}
          style={{ borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10, gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontWeight: '700', color: colors.ink, flex: 1 }} numberOfLines={detail === r.id ? undefined : 2}>{r.message}</Text>
            <Pill label={KIND[r.kind]} />
          </View>
          <Body muted>{[when(r.created_at), r.member_name ?? (r.member_phone ? formatKenyanPhone(r.member_phone) : 'Not signed in'), r.route, device(r.user_agent)].filter(Boolean).join(' · ')}</Body>
          {detail === r.id && r.stack && <Text selectable style={{ fontSize: 11, color: colors.muted, fontFamily: 'monospace' }}>{r.stack.slice(0, 1200)}</Text>}
        </Pressable>
      ))}
    </Card>
  );
}
