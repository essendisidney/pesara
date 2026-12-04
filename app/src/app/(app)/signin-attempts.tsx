// Unknown numbers that tried to sign in: who it may be, and call or ignore. Staff only.
import { Redirect, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, View } from 'react-native';

import { Body, Button, Card, Empty, ErrorText, ScrollScreen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { TopTitle } from '@/components/top';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';

type Attempt = { id: string; phone: string; attempts: number; first_at: string; last_at: string; guess: string | null };

const when = (s: string) => new Date(s).toLocaleString('en-KE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function SigninAttempts() {
  const t = useT();
  const { profile } = useAuth();
  const [rows, setRows] = useState<Attempt[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('signin_attempts_list');
    if (e) return setError(friendlyError(e));
    setError(null); setRows((data as Attempt[]) ?? []);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  if (profile && profile.role !== 'admin' && profile.role !== 'operations') return <Redirect href="/" />;

  async function ignore(id: string) {
    const { error: e } = await supabase.rpc('ignore_signin_attempt', { p_id: id });
    if (e) return setError(friendlyError(e));
    load();
  }

  return (
    <ScrollScreen title={t('Unknown sign-ins')} onRefresh={load} top={
      <TopTitle icon="shield-outline" title={rows ? t('{n} to call', { n: rows.length }) : t('Unknown sign-ins')}
        sub={t('Numbers not registered with Pesara that tried to sign in. Call to find out who it is.')} />
    }>
      {error && <ErrorText>{error}</ErrorText>}
      {rows && rows.length === 0 && <Empty icon="shield-checkmark-outline" title={t('No unknown sign-ins')} body={t('Every sign-in came from a registered number.')} />}
      {rows?.map((a) => (
        <Card key={a.id}>
          <Body>{formatKenyanPhone(a.phone)}</Body>
          <Body muted>{t('{n} tries · last {time}', { n: a.attempts, time: when(a.last_at) })}</Body>
          <Body muted>{a.guess ?? t('Not known to Pesara')}</Body>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
            <View style={{ flex: 1 }}><Button label={t('Call')} onPress={() => Linking.openURL(`tel:+${a.phone}`)} /></View>
            <View style={{ flex: 1 }}><Button label={t('Ignore')} variant="ghost" onPress={() => ignore(a.id)} /></View>
          </View>
        </Card>
      ))}
    </ScrollScreen>
  );
}
