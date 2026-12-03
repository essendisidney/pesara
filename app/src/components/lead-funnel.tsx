import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { Body, Button, Card, Heading } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Row = { source: string; leads: number; called: number; called_same_day: number; registered: number; first_order: number };

// Website leads by where they came from (?utm_source= on our links): leads, called the same day,
// registered, first order. Visitor counts are in Vercel Web Analytics.
export function LeadFunnel() {
  const t = useT();
  const [rows, setRows] = useState<Row[] | null>(null);
  useFocusEffect(useCallback(() => { supabase.rpc('lead_funnel', { p_days: 30 }).then(({ data }) => setRows((data as Row[]) ?? [])); }, []));
  if (!rows) return null;
  const sum = (k: keyof Row) => rows.reduce((a, r) => a + Number(r[k] || 0), 0);
  const cell = (v: string | number, bold = false) => <Text style={{ flex: 1, textAlign: 'right', color: colors.ink, fontWeight: bold ? '800' : '500', fontVariant: ['tabular-nums'] }}>{v}</Text>;
  return (
    <Card>
      <Heading>{t('Website leads, last 30 days')}</Heading>
      {rows.length === 0 ? <Body muted>{t('No leads yet. Share links with ?utm_source= so each channel is counted.')}</Body> : (
        <>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Text style={{ flex: 1.4, color: colors.muted, fontSize: 12 }}>{t('From')}</Text>
            {[t('Leads'), t('Called same day'), t('Registered'), t('First order')].map((h) => <Text key={h} style={{ flex: 1, textAlign: 'right', color: colors.muted, fontSize: 12 }}>{h}</Text>)}
          </View>
          {rows.map((r) => (
            <View key={r.source} style={{ flexDirection: 'row', gap: 6 }}>
              <Text style={{ flex: 1.4, color: colors.ink }} numberOfLines={1}>{r.source}</Text>
              {cell(r.leads)}{cell(r.called_same_day)}{cell(r.registered)}{cell(r.first_order)}
            </View>
          ))}
          <View style={{ flexDirection: 'row', gap: 6, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 6 }}>
            <Text style={{ flex: 1.4, color: colors.ink, fontWeight: '800' }}>{t('Total')}</Text>
            {cell(sum('leads'), true)}{cell(sum('called_same_day'), true)}{cell(sum('registered'), true)}{cell(sum('first_order'), true)}
          </View>
        </>
      )}
      <Button label={t('See all leads')} variant="ghost" icon="globe-outline" onPress={() => router.push('/officer/leads')} />
    </Card>
  );
}
