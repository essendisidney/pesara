import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PullScrollView } from '@/components/refresh';
import { Card, Empty, GreenTop, ListItem, TOP_GREEN, type IconName } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors, fonts, space } from '@/theme';
import { useT } from '@/lib/i18n';
import { dateLocale } from '@/lib/lang-state';

type Entry = {
  request_id: string | null;
  ref: string;
  product_code: string | null;
  at: string;
  kind: 'financed' | 'payment' | 'fee' | 'savings' | 'refund';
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


const how = (c: string, t: ReturnType<typeof useT>) => c.replace(/^mpesa /, 'M-Pesa ').replace(/^cash /, t('Cash') + ' ').replace(/^bank /, t('Bank') + ' ').replace(/^collection /, t('Via your officer') + ' ');
const FEE: Record<string, string> = { registration: 'Registration', upfront: 'Deposit and fee', passbook: 'Passbook', group_book: 'Group Book', maintenance: 'Monthly fee' };

/** Each line says what happened in the member's own terms: what she paid, what Pesara paid for her, what came back. */
function describe(e: Entry, t: ReturnType<typeof useT>): { icon: IconName; tone: 'green' | 'yellow' | 'red'; title: string; subtitle: string; right: string } {
  const amt = formatKsh(e.amount_minor);
  switch (e.kind) {
    case 'payment': return { icon: 'arrow-up-circle-outline', tone: 'green', title: t('Payment'), subtitle: `${e.ref} · ${how(e.counterparty, t)}`, right: `− ${amt}` };
    case 'financed': return { icon: 'cube-outline', tone: 'yellow', title: t('Stock bought'), subtitle: t('{ref} · paid to {name} · your price', { ref: e.ref, name: e.counterparty }), right: amt };
    case 'fee': return { icon: 'receipt-outline', tone: 'green', title: t(FEE[e.counterparty] ?? 'Fee'), subtitle: e.ref, right: `− ${amt}` };
    case 'savings': return { icon: 'wallet-outline', tone: 'green', title: t('Saved'), subtitle: e.counterparty ?? '', right: amt };
    case 'refund': return { icon: 'arrow-down-circle-outline', tone: 'yellow', title: t('Refund'), subtitle: `${e.ref} · ${e.counterparty}`, right: `+ ${amt}` };
    default: return { icon: 'ellipse-outline', tone: 'yellow', title: e.kind, subtitle: e.ref, right: amt };
  }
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
    <SafeAreaView style={{ flex: 1, backgroundColor: TOP_GREEN }} edges={['top']}>
      <PullScrollView contentContainerStyle={{ padding: space.lg, gap: 14, paddingBottom: 120, flexGrow: 1, backgroundColor: colors.paper }} onRefresh={load}>
        <GreenTop>
          <Text style={{ color: '#F8F6EF', fontFamily: fonts.display, fontSize: 26, letterSpacing: -0.6 }}>{t('Activity')}</Text>
          {profile?.member_no && <Text style={{ color: '#9FC4B9', fontSize: 14.5, lineHeight: 20 }}>{t('Statement for member {no}. This matches your account in Pesara’s books.', { no: profile.member_no })}</Text>}
        </GreenTop>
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
                {...describe(e, t)}
                rightSub={new Date(e.at).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })}
                onPress={e.request_id ? () => router.push({ pathname: '/finance/[id]', params: { id: e.request_id } }) : undefined}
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
