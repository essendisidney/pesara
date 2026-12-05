// Staff Members tab: every member, newest first, searchable by name, phone or member number.
// The green top counts who is waiting for review or has not finished joining (tap to act);
// tapping a count filters the list (tap again for everyone); tapping a member opens their full record.
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { H } from '@/components/premium';
import { Body, Card, Pill, ScrollScreen } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';

type M = { id: string; full_name: string | null; phone: string; member_no: string | null; status: string; created_at: string };
type F = 'all' | 'active' | 'waiting' | 'unfinished';

// Plain words for each account status. Anything not listed shows as "On hold".
const STATUS: Record<string, { label: string; tone: 'warn' | 'bad' | 'neutral' }> = {
  under_review: { label: 'Waiting', tone: 'warn' },
  pending_kyc: { label: 'Not finished', tone: 'neutral' },
  rejected: { label: 'Not approved', tone: 'bad' },
};

export default function MembersTab() {
  const t = useT();
  const [rows, setRows] = useState<M[] | null>(null);
  const [q, setQ] = useState('');
  const [f, setF] = useState<F>('all');
  const load = useCallback(async () => {
    const { data } = await supabase.from('profiles').select('id, full_name, phone, member_no, status, created_at')
      .eq('role', 'member').order('created_at', { ascending: false }).limit(500);
    setRows((data as M[]) ?? []);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const all = rows ?? [];
  const n = {
    active: all.filter((m) => m.status === 'active').length,
    waiting: all.filter((m) => m.status === 'under_review').length,
    unfinished: all.filter((m) => m.status === 'pending_kyc').length,
  };
  const s = q.trim().toLowerCase().replace(/\s/g, '');
  const digits = s.replace(/^0/, '');
  const shown = all
    .filter((m) => f === 'all' || (f === 'active' ? m.status === 'active' : f === 'waiting' ? m.status === 'under_review' : m.status === 'pending_kyc'))
    .filter((m) => !s
      || (m.full_name ?? '').toLowerCase().replace(/\s/g, '').includes(s)
      || (digits.length >= 3 && m.phone.includes(digits))
      || (m.member_no ?? '').toLowerCase().includes(s));

  const tile = (count: number, label: string, onPress: () => void, lime: boolean) => (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => ({ flex: 1, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12, gap: 2, backgroundColor: lime ? H.gold : 'rgba(0,0,0,0.18)', opacity: pressed ? 0.9 : 1 })}>
      <Text style={{ fontFamily: fonts.figure, fontSize: 22, color: lime ? H.bg : H.cream }}>{String(count)}</Text>
      <Text style={{ fontSize: 12, color: lime ? H.bg : H.soft }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );

  return (
    <ScrollScreen title={t('Members')} back={false} onRefresh={load}
      top={
        <View style={{ gap: 14 }}>
          <View style={{ gap: 2 }}>
            <Text style={{ color: H.cream, fontFamily: fonts.figure, fontSize: 52, lineHeight: 56 }}>{rows ? String(all.length) : '…'}</Text>
            <Text style={{ color: H.soft, fontSize: 15 }}>{t('members on Pesara')}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {tile(n.active, t('Active'), () => setF(f === 'active' ? 'all' : 'active'), f === 'active')}
            {tile(n.waiting, t('Waiting'), () => setF(f === 'waiting' ? 'all' : 'waiting'), f === 'waiting' || (f === 'all' && n.waiting > 0))}
            {tile(n.unfinished, t('Not finished'), () => setF(f === 'unfinished' ? 'all' : 'unfinished'), f === 'unfinished')}
          </View>
        </View>
      }>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, borderRadius: 999, paddingHorizontal: 16, height: 50, borderWidth: 1, borderColor: colors.line }}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder={t('Name, phone or member number')} placeholderTextColor="#9AA8A2"
          accessibilityLabel={t('Find a member')} style={{ flex: 1, fontSize: 16, color: colors.ink, height: 48 }} />
        {!!q && <Pressable onPress={() => setQ('')} hitSlop={10} accessibilityLabel={t('Close')}><Ionicons name="close-circle" size={18} color={colors.muted} /></Pressable>}
      </View>
      <Card>
        {shown.slice(0, 200).map((m, i) => {
          const st = m.status === 'active' ? null : STATUS[m.status] ?? { label: 'On hold', tone: 'bad' as const };
          const initials = (m.full_name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
          return (
            <Pressable key={m.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/admin/member/[id]', params: { id: m.id } })}
              style={({ pressed }) => [{ paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }, i > 0 && { borderTopWidth: 1, borderTopColor: colors.line }, pressed && { opacity: 0.7 }]}>
              <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.greenSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.display, color: colors.green, fontSize: 15 }}>{initials}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontWeight: '700', color: colors.ink, fontSize: 15 }} numberOfLines={1}>{m.full_name ?? t('No name')}</Text>
                <Text style={{ color: colors.muted, fontSize: 13 }} numberOfLines={1}>{[formatKenyanPhone(m.phone), m.member_no].filter(Boolean).join(' · ')}</Text>
              </View>
              {st && <Pill label={t(st.label)} tone={st.tone} />}
              <Ionicons name="chevron-forward" size={18} color="#A9B5AF" />
            </Pressable>
          );
        })}
        {rows && shown.length === 0 && <Body muted>{t('No member matches.')}</Body>}
      </Card>
    </ScrollScreen>
  );
}
