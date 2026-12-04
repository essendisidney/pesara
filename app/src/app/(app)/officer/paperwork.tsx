import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ContractsCard } from '@/components/contract-view';
import { ReceiptsCard } from '@/components/order-extras';
import { Body, Card, Empty, Loading, Pill, ScrollScreen } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { formatDate, formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { TopStats, TopTitle, TopSkeleton } from '@/components/top';

type Item = {
  request_id: string; ref: string; status: string; member_name: string | null; member_phone: string; cost_minor: number;
  paid_at: string | null; signed: boolean; link_sent_at: string | null; receipt: boolean;
};

// The paperwork still owed on the officer's clients' orders: the signed agreement and the wholesaler
// receipt. Both are needed for the Shariah audit.
export default function Paperwork() {
  const t = useT();
  const [items, setItems] = useState<Item[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => supabase.rpc('officer_paperwork').then(({ data }) => setItems((data as Item[]) ?? [])), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!items) return <ScrollScreen title={t('Paperwork')} top={<TopSkeleton />}><Loading /></ScrollScreen>;
  return (
    <ScrollScreen title={t('Paperwork')} onRefresh={load} top={<View style={{ gap: 14 }}>
      <TopTitle icon="document-text-outline" title={items.length ? t('{n} orders to fix', { n: items.length }) : t('All paperwork done')} sub={t('Each order needs a signed agreement and a receipt photo.')} />
      <TopStats items={[
        { label: t('Not signed'), value: String(items.filter((x) => !x.signed).length), lime: true },
        { label: t('Receipt missing'), value: String(items.filter((x) => x.paid_at && !x.receipt).length) },
      ]} />
    </View>}>
      {items.length === 0 && <Empty icon="checkmark-done-outline" title={t('All paperwork done')} body={t('Every open order has a signed agreement and a receipt.')} />}
      {items.map((x) => (
        <Card key={x.request_id}>
          <Pressable onPress={() => setOpen(open === x.request_id ? null : x.request_id)} accessibilityRole="button" style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ fontWeight: '800', color: colors.ink, flex: 1 }}>{x.member_name ?? formatKenyanPhone(x.member_phone)}</Text>
              <Text style={{ color: colors.muted }}>{`${x.ref} · ${formatKsh(x.cost_minor)}`}</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {!x.signed && <Pill label={x.link_sent_at ? t('Not signed · link sent {date}', { date: formatDate(x.link_sent_at) }) : t('Agreement not signed')} tone="warn" />}
              {x.paid_at && !x.receipt && <Pill label={t('Receipt missing')} tone="bad" />}
            </View>
            <Text style={{ color: colors.green, fontWeight: '700' }}>{open === x.request_id ? t('Close') : t('Fix now')}</Text>
          </Pressable>
          {open === x.request_id && (
            <View style={{ gap: 12 }}>
              {!x.signed && <ContractsCard requestId={x.request_id} staff />}
              {x.paid_at && !x.receipt && <ReceiptsCard requestId={x.request_id} onChange={load} />}
            </View>
          )}
        </Card>
      ))}
    </ScrollScreen>
  );
}
