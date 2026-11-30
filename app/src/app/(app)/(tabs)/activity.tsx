import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, Empty, ListItem, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors, space } from '@/theme';

type Entry = {
  request_id: string;
  ref: string;
  product_code: string;
  at: string;
  kind: 'financed' | 'payment';
  counterparty: string;
  amount_minor: number;
};

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export default function Activity() {
  const { session, profile } = useAuth();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!session) return;
    const { data } = await supabase.from('member_activity').select('*').eq('member_id', session.user.id).order('at', { ascending: false });
    setEntries((data as Entry[]) ?? []);
  }, [session]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const groups: { day: string; items: Entry[] }[] = [];
  for (const e of entries) {
    const day = dayLabel(e.at);
    const g = groups.find((x) => x.day === day);
    if (g) g.items.push(e);
    else groups.push({ day, items: [e] });
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <Title>Activity</Title>
        {profile?.member_no && <Text style={styles.sub}>Statement for member {profile.member_no}. This matches your account in Pesara’s books.</Text>}
        {entries.length === 0 && (
          <Card>
            <Empty icon="receipt-outline" title="No activity yet" body="Payouts and your payments will show here." />
          </Card>
        )}
        {groups.map((g) => (
          <Card key={g.day}>
            <Text style={styles.day}>{g.day}</Text>
            {g.items.map((e, i) => (
              <ListItem
                key={`${e.request_id}-${e.kind}-${i}`}
                icon={e.kind === 'payment' ? 'arrow-up-circle-outline' : 'arrow-down-circle-outline'}
                tone={e.kind === 'payment' ? 'green' : 'yellow'}
                title={e.kind === 'payment' ? 'Payment' : 'Payout'}
                subtitle={e.kind === 'payment' ? e.counterparty.replace(/^mpesa /, 'M-Pesa ').replace(/^cash /, 'Cash ').replace(/^bank /, 'Bank ') : `To ${e.counterparty}`}
                right={`${e.kind === 'payment' ? '−' : '+'} ${formatKsh(e.amount_minor)}`}
                rightSub={new Date(e.at).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })}
                onPress={() => router.push({ pathname: '/finance/[id]', params: { id: e.request_id } })}
              />
            ))}
          </Card>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  sub: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  day: { fontSize: 13, fontWeight: '800', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
});
