// Admin → Security: the database's own daily self-check (06:20 Nairobi), its history, and a run-now button.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Loading, Pill, Row } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { formatDate } from '@/lib/money';
import { formatKenyanPhone, normalizeKenyanPhone } from '@/lib/phone';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Finding = { level: 'critical' | 'warning'; check: string; detail: string };
type Run = { id: number; run_at: string; critical: number; warnings: number; findings: Finding[] };

const when = (iso: string) => new Date(iso).toLocaleString('en-KE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function SecurityPanel() {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    supabase.from('security_checks').select('*').order('run_at', { ascending: false }).limit(30)
      .then(({ data, error: e }) => { if (e) setError(friendlyError(e)); else setRuns((data as Run[]) ?? []); });
  }, []);
  useFocusEffect(load);

  async function runNow() {
    setBusy(true); setError(null);
    const { error: e } = await supabase.rpc('security_selfcheck');
    setBusy(false);
    if (e) setError(friendlyError(e)); else load();
  }

  if (!runs) return error ? <ErrorText>{error}</ErrorText> : <Loading />;
  const last = runs[0];
  return (
    <>
      <Heading>Security</Heading>
      <Body muted>The database checks itself every morning at 06:20: data exposure, books balancing, sealed contracts, admin list, unusual payouts and overrides. Anything critical is sent to you by SMS. A security agent also reviews every change daily and on Saturdays; its runs and fixes are in GitHub and the scheduled task history.</Body>
      {last && (
        <Card style={{ backgroundColor: last.critical ? colors.dangerSoft : colors.greenSoft }}>
          <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 16 }}>
            {last.critical ? `${last.critical} critical issue${last.critical > 1 ? 's' : ''}` : 'No critical issues'}
          </Text>
          <Body muted>{`Last check ${when(last.run_at)} · ${last.warnings} to look at`}</Body>
          {last.findings.map((f, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
              <Pill label={f.level === 'critical' ? 'Critical' : 'Check'} tone={f.level === 'critical' ? 'bad' : 'warn'} />
              <Text style={{ flex: 1, color: colors.ink, lineHeight: 20 }}>{`${f.check}: ${f.detail}`}</Text>
            </View>
          ))}
        </Card>
      )}
      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Run the check now" variant="ghost" icon="shield-checkmark-outline" onPress={runNow} loading={busy} />
      <Joining />
      {runs.length > 1 && (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.ink }}>History</Text>
          {runs.slice(1).map((r) => (
            <View key={r.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Body muted>{when(r.run_at)}</Body>
              <Pill label={r.critical ? `${r.critical} critical` : `${r.warnings} to check`} tone={r.critical ? 'bad' : r.warnings ? 'warn' : 'good'} />
            </View>
          ))}
        </Card>
      )}
    </>
  );
}

type Invite = { phone: string; full_name: string | null; note: string | null; created_at: string; expires_at: string };

function Joining() {
  const [mode, setMode] = useState<'invite' | 'open' | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const [{ data: m }, { data: i }] = await Promise.all([
      supabase.from('join_settings').select('mode').maybeSingle(),
      supabase.from('member_invites').select('*').gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(20),
    ]);
    setMode(((m as { mode: 'invite' | 'open' } | null)?.mode) ?? 'invite');
    setInvites((i as Invite[]) ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function invite() {
    setError(null); setMsg(null);
    const p = normalizeKenyanPhone(phone);
    if (!p) return setError('Enter a valid Kenyan mobile number.');
    const { error: e } = await supabase.rpc('invite_member', { p_phone: p, p_name: name, p_note: note });
    if (e) return setError(friendlyError(e));
    setMsg(`${formatKenyanPhone(p)} can now sign in to join. The invitation lasts 30 days.`);
    setPhone(''); setName(''); setNote(''); load();
  }
  function toggle() {
    const next = mode === 'invite' ? 'open' : 'invite';
    confirmAction(next === 'open' ? 'Let anyone join?' : 'Back to invitation only?',
      next === 'open' ? 'Any phone number will be able to create an account without being registered first.' : 'Only numbers registered by staff or invited here can create an account.',
      next === 'open' ? 'Open joining' : 'Invitation only', async () => {
        const { error: e } = await supabase.rpc('set_join_mode', { p_mode: next });
        if (e) setError(friendlyError(e)); else load();
      });
  }

  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <Text style={{ fontWeight: '800', color: colors.ink, flex: 1 }}>Who can join</Text>
        {mode && <Pill label={mode === 'invite' ? 'Invitation only' : 'Open to anyone'} tone={mode === 'invite' ? 'good' : 'warn'} />}
      </View>
      <Body muted>A new number can only make an account if a field officer registered it, it is on the staff list, or you invite it here. Anyone else is refused before an SMS is sent.</Body>
      <Field label="Invite a number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0712 345 678" />
      <Field label="Name (optional)" value={name} onChangeText={setName} autoCapitalize="words" />
      <Field label="How you know them (optional)" value={note} onChangeText={setNote} />
      <Button label="Invite" variant="ghost" icon="person-add-outline" onPress={invite} />
      {msg && <Text style={{ color: colors.good, fontWeight: '700' }}>{msg}</Text>}
      {error && <ErrorText>{error}</ErrorText>}
      {invites.map((i) => (
        <Row key={i.phone} label={`${formatKenyanPhone(i.phone)}${i.full_name ? ` · ${i.full_name}` : ''}`} value={`until ${formatDate(i.expires_at.slice(0, 10))}`} />
      ))}
      <Button label={mode === 'invite' ? 'Let anyone join' : 'Back to invitation only'} variant="ghost" onPress={toggle} />
    </Card>
  );
}
