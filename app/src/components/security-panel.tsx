// Admin → Security: the database's own daily self-check (06:20 Nairobi), its history, and a run-now button.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Heading, Loading, Pill } from '@/components/ui';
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
