// Staff Members tab: every member, newest first, searchable by name, phone or member number.
// Tapping one opens their full record. The quick lists cover the day's follow-ups.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Card, Field, ListItem, Pill, ScrollScreen } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';

type M = { id: string; full_name: string | null; phone: string; member_no: string | null; status: string; created_at: string };

export default function MembersTab() {
  const t = useT();
  const [rows, setRows] = useState<M[] | null>(null);
  const [q, setQ] = useState('');
  const load = useCallback(async () => {
    const { data } = await supabase.from('profiles').select('id, full_name, phone, member_no, status, created_at')
      .eq('role', 'member').order('created_at', { ascending: false }).limit(500);
    setRows((data as M[]) ?? []);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const s = q.trim().toLowerCase().replace(/\s/g, '');
  const digits = s.replace(/^0/, '');
  const shown = (rows ?? []).filter((m) => !s
    || (m.full_name ?? '').toLowerCase().replace(/\s/g, '').includes(s)
    || (digits.length >= 3 && m.phone.includes(digits))
    || (m.member_no ?? '').toLowerCase().includes(s));

  return (
    <ScrollScreen title={t('Members')} back={false} onRefresh={load}
      top={<View style={{ gap: 2 }}><Text style={{ color: '#F8F6EF', fontFamily: fonts.figure, fontSize: 56, lineHeight: 60 }}>{rows ? String(rows.length) : '…'}</Text><Text style={{ color: '#9FC4B9', fontSize: 15 }}>{t('members on Pesara')}</Text></View>}>
      <View style={{ gap: 8 }}>
        <ListItem icon="time-outline" tone="yellow" title={t('Waiting for review')} onPress={() => router.push('/admin?tab=members')} />
        <ListItem icon="create-outline" tone="red" title={t('Not signed, missing ID')} onPress={() => router.push('/officer/paperwork')} />
      </View>
      <Field label={t('Find a member')} value={q} onChangeText={setQ} placeholder={t('Name, phone or member number')} />
      {rows && <Body muted>{t('{n} members', { n: shown.length })}</Body>}
      <Card>
        {shown.slice(0, 200).map((m, i) => (
          <Pressable key={m.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/admin/member/[id]', params: { id: m.id } })}
            style={({ pressed }) => [{ paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }, i > 0 && { borderTopWidth: 1, borderTopColor: colors.line }, pressed && { opacity: 0.7 }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.ink, fontSize: 15 }}>{m.full_name ?? t('No name')}</Text>
              <Text style={{ color: colors.muted, fontSize: 13 }}>{[formatKenyanPhone(m.phone), m.member_no].filter(Boolean).join(' · ')}</Text>
            </View>
            {m.status !== 'active' && <Pill label={m.status === 'pending_kyc' ? t('Not finished') : t(m.status)} tone="warn" />}
          </Pressable>
        ))}
        {rows && shown.length === 0 && <Body muted>{t('No member matches.')}</Body>}
      </Card>
    </ScrollScreen>
  );
}
