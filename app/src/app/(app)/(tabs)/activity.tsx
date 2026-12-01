import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PullScrollView } from '@/components/refresh';
import { Card, Empty, ListItem, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors, space } from '@/theme';
import { useT } from '@/lib/i18n';
import { dateLocale } from '@/lib/lang-state';

type Entry = {
  request_id: string;
  ref: string;
  product_code: string;
  at: string;
  kind: 'financed' | 'payment';
  counterparty: string;
  amount_minor: number;
};

function dayLabel(iso: string, t: (s: string) => string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return t('Today');
  if (d.toDateString() === yesterday.toDateString()) return t('Yesterday');
  return d.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export default function Activity() {
  const { session, profile } = useAuth();
  const t = useT();
  const [entries, setEntries] = useState<Entry[]>([]);

  const load = useCallback(async () => {
    if (!session) return;
    const { data } = await supabase.from('member_activity').select('*').eq('member_id', session.user.id).order('at', { ascending: false });
    setEntries((data as Entry[]) ?? []);
  }, [session]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const groups: { day: string; items: Entry[] }[] = [];
  for (const e of entries) {
    const day = dayLabel(e.at, t);
    const g = groups.find((x) => x.day === day);
    if (g) g.items.push(e);
    else groups.push({ day, items: [e] });
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top']}>
      <PullScrollView contentContainerStyle={{ padding: space.lg, gap: 14, paddingBottom: 120 }} onRefresh={load}>
        <Title>{t('Activity')}</Title>
        {profile?.member_no && <Text style={styles.sub}>{t('Statement for member {no}. This matches your account in Pesara’s books.', { no: profile.member_no })}</Text>}
        {entries.length === 0 && (
          <Card>
            <Empty icon="receipt-outline" title={t('No activity yet')} body={t('Payouts and your payments will show here.')} />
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
                title={e.kind === 'payment' ? t('Payment') : t('Payout')}
                subtitle={e.kind === 'payment' ? e.counterparty.replace(/^mpesa /, 'M-Pesa ').replace(/^cash /, t('Cash') + ' ').replace(/^bank /, t('Bank') + ' ') : t('To {name}', { name: e.counterparty })}
                right={`${e.kind === 'payment' ? '−' : '+'} ${formatKsh(e.amount_minor)}`}
                rightSub={new Date(e.at).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })}
                onPress={() => router.push({ pathname: '/finance/[id]', params: { id: e.request_id } })}
              />
            ))}
          </Card>
        ))}
      </PullScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  sub: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  day: { fontSize: 13, fontWeight: '800', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
});
