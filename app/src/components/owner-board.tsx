// The owner's Today and Risks tabs. One call (owner_board) gives the numbers, what waits on the owner, and the risk counts.
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Card, ErrorText, Heading } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

export type Board = {
  in_minor: number; out_minor: number; book_minor: number; late_clients: number; late_minor: number; owed_to_staff_minor: number;
  second: number; new_clients: number; signins: number; complaints: number; unsigned_paid: number;
};

export function useOwnerBoard(on: boolean) {
  const [b, setB] = useState<Board | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    if (!on) return;
    supabase.rpc('owner_board').then(({ data, error }) => { if (error) setErr(friendlyError(error)); else { setErr(null); setB(data as Board); } });
  }, [on]);
  useFocusEffect(load);
  return { b, err, load };
}

export const riskCount = (b: Board | null) =>
  b ? [b.late_clients, b.unsigned_paid, b.signins, b.complaints, Number(b.owed_to_staff_minor) > 0 ? 1 : 0].filter((n) => Number(n) > 0).length : 0;

function Line({ dot, title, sub, value, onPress }: { dot?: string; title: string; sub: string; value: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line }}>
      {dot && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: dot }} />}
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: '700', color: colors.ink, fontSize: 15 }}>{title}</Text>
        <Text style={{ color: colors.muted, fontSize: 13 }}>{sub}</Text>
      </View>
      <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 16 }}>{value}</Text>
      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  );
}

/** The four numbers, white on the green top; tap for all the numbers. */
export function OwnerNumbers({ b }: { b: Board | null }) {
  if (!b) return null;
  const nums = [
    { label: 'In today', value: formatKsh(b.in_minor) },
    { label: 'Out today', value: formatKsh(b.out_minor) },
    { label: 'In KCB (books)', value: formatKsh(b.book_minor) },
    { label: 'Late', value: `${b.late_clients} · ${formatKsh(b.late_minor)}` },
  ];
  return (
    <Pressable onPress={() => router.push('/glance')} accessibilityRole="button" accessibilityLabel="Open all the numbers" style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
      {nums.map((n) => (
        <View key={n.label} style={{ width: '50%' }}>
          <Text style={{ color: '#B9CFCB', fontSize: 13 }}>{n.label}</Text>
          <Text style={{ color: '#fff', fontSize: 20, fontWeight: '800' }} numberOfLines={1} adjustsFontSizeToFit>{n.value}</Text>
        </View>
      ))}
    </Pressable>
  );
}

export function OwnerToday({ b, err, go, numbers = true }: { b: Board | null; err: string | null; go: (v: string) => void; numbers?: boolean }) {
  if (err) return <ErrorText>{err}</ErrorText>;
  if (!b) return null;
  const nums = [
    { label: 'In today', value: formatKsh(b.in_minor) },
    { label: 'Out today', value: formatKsh(b.out_minor) },
    { label: 'In KCB (books)', value: formatKsh(b.book_minor) },
    { label: 'Late', value: `${b.late_clients} · ${formatKsh(b.late_minor)}` },
  ];
  const jobs = [
    { n: Number(b.second), title: 'Payments waiting for your second approval', to: 'in' },
    { n: Number(b.new_clients), title: 'New clients to approve', to: 'in' },
    { n: Number(b.signins), title: 'Unknown numbers trying to sign in', to: '/signin-attempts' },
  ].filter((j) => j.n > 0);
  return (
    <>
      {numbers && <Pressable onPress={() => router.push('/glance')} accessibilityRole="button" accessibilityLabel="Open all the numbers"
        style={{ backgroundColor: colors.green, borderRadius: 20, padding: 18, flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
        {nums.map((n) => (
          <View key={n.label} style={{ width: '50%' }}>
            <Text style={{ color: '#B9CFCB', fontSize: 13 }}>{n.label}</Text>
            <Text style={{ color: '#fff', fontSize: 20, fontWeight: '800' }} numberOfLines={1} adjustsFontSizeToFit>{n.value}</Text>
          </View>
        ))}
      </Pressable>}
      {numbers && <Body muted>Tap for all the numbers since we started.</Body>}
      <Heading>{jobs.length ? `Waiting on you (${jobs.reduce((a, j) => a + j.n, 0)})` : 'Waiting on you'}</Heading>
      <Card>
        {jobs.length === 0 && <Body muted>Nothing is waiting on you.</Body>}
        {jobs.map((j) => <Line key={j.title} title={j.title} sub="Tap to open" value={String(j.n)} onPress={() => (j.to.startsWith('/') ? router.push(j.to as never) : go(j.to))} />)}
      </Card>
    </>
  );
}

export function OwnerRisks({ b, err, go }: { b: Board | null; err: string | null; go: (v: string) => void }) {
  if (err) return <ErrorText>{err}</ErrorText>;
  if (!b) return null;
  const red = colors.danger, amber = '#D98A00', ok = colors.green;
  const tone = (n: number, bad: string) => (n > 0 ? bad : ok);
  return (
    <>
      <Body muted>Each line opens the list behind it.</Body>
      <Card>
        <Line dot={tone(b.late_clients, red)} title="Late clients" sub={`${formatKsh(b.late_minor)} overdue`} value={String(b.late_clients)} onPress={() => router.push('/officer/repayments')} />
        <Line dot={tone(b.unsigned_paid, red)} title="Paid out, not signed" sub="Money out with no signed contract" value={String(b.unsigned_paid)} onPress={() => router.push('/officer/paperwork')} />
        <Line dot={tone(b.signins, amber)} title="Unknown sign-in tries" sub="Numbers not on the app" value={String(b.signins)} onPress={() => router.push('/signin-attempts')} />
        <Line dot={tone(b.complaints, amber)} title="Open complaints" sub="Not yet resolved" value={String(b.complaints)} onPress={() => go('complaints')} />
        <Line dot={tone(Number(b.owed_to_staff_minor), amber)} title="Owed to staff" sub="Paid from their own M-Pesa" value={formatKsh(b.owed_to_staff_minor)} onPress={() => go('staff')} />
        <Line title="Security check" sub="Run it and see what is open" value="" onPress={() => go('security')} />
      </Card>
    </>
  );
}
