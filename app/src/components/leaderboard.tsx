// Field officer leaderboard for this month, ranked by repayments collected, then on-time rate.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { Card } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { dateLocale } from '@/lib/lang-state';
import { formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';

type Row = {
  officer_id: string; name: string | null; is_me: boolean; new_clients: number; clients: number; orders: number;
  lent_minor: number; collected_minor: number; on_time_pct: number | null; late_minor: number; book_minor: number;
};

export function Leaderboard() {
  const t = useT();
  const [data, setData] = useState<{ month: string; officers: Row[] } | null>(null);
  const load = useCallback(() => {
    supabase.rpc('officer_leaderboard', { p_month: null }).then(({ data: d }) => setData((d as { month: string; officers: Row[] }) ?? null));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  if (!data || data.officers.length === 0) return null;
  const month = new Date(data.month + 'T00:00').toLocaleDateString(dateLocale(), { month: 'long' });

  return (
    <Card>
      <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.ink }}>{t('Team this month ({month})', { month })}</Text>
      {data.officers.map((o, i) => (
        <View key={o.officer_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8,
          borderTopWidth: i ? 1 : 0, borderTopColor: colors.line, backgroundColor: o.is_me ? colors.greenSoft : 'transparent', borderRadius: o.is_me ? 12 : 0, paddingHorizontal: o.is_me ? 8 : 0 }}>
          <Text style={{ width: 22, fontWeight: '800', color: i === 0 ? '#B07A00' : colors.muted, fontSize: 16 }}>{i + 1}</Text>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontWeight: '800', color: colors.ink }} numberOfLines={1}>{(o.name ?? '').split(' ').slice(0, 2).join(' ')}{o.is_me ? ` · ${t('you')}` : ''}</Text>
            <Text style={{ color: colors.muted, fontSize: 12.5 }}>
              {t('{n} new clients · {o} orders · {lent} paid out', { n: o.new_clients, o: o.orders, lent: formatKsh(o.lent_minor) })}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            <Text style={{ fontWeight: '800', color: colors.ink, fontVariant: ['tabular-nums'] }}>{formatKsh(o.collected_minor)}</Text>
            <Text style={{ fontSize: 12, color: o.late_minor > 0 ? colors.danger : colors.muted }}>
              {o.late_minor > 0 ? t('{amount} late', { amount: formatKsh(o.late_minor) }) : o.on_time_pct != null ? t('{p}% on time', { p: o.on_time_pct }) : t('collected')}
            </Text>
          </View>
        </View>
      ))}
    </Card>
  );
}
