import { Redirect, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { Body, ErrorText, ScrollScreen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { shillings } from '@/components/premium';
import { supabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';

type Item = { label: string; value: number | null; money?: boolean; of?: number; pct?: boolean; tone?: 'warn' | 'bad' | null };
type Officer = { name: string; members: number; orders: number; collected_minor: number | null };
type Glance = { as_of: string; money: boolean; sections: { title: string; since?: string; items: Item[] }[]; officers: Officer[] };

const TONE = { warn: '#9A6700', bad: colors.danger } as const;

// Every key number of the business on one screen, live from the books.
export default function AtAGlance() {
  const t = useT();
  const { profile } = useAuth();
  const [g, setG] = useState<Glance | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('at_a_glance');
    if (e) return setError(friendlyError(e));
    setError(null); setG(data as Glance);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  if (profile && profile.role !== 'admin' && profile.role !== 'operations') return <Redirect href="/" />;

  const show = (i: Item) => i.value == null ? '–' : i.money ? `KSh ${shillings(i.value)}` : i.pct ? `${i.value}%` : i.value.toLocaleString('en-KE');

  return (
    <ScrollScreen title={t('At a glance')} onRefresh={load}>
      {error && <ErrorText>{error}</ErrorText>}
      {g && <Body muted>{t('Live · {time}', { time: new Date(g.as_of).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' }) })}</Body>}
      {g?.sections.map((s) => (
        <View key={s.title} style={{ gap: 8 }}>
          <Text style={{ fontFamily: fonts.displayMedium, fontSize: 17, color: colors.ink, marginTop: 6 }}>
            {t(s.title)}
            {s.since ? <Text style={{ fontSize: 13, color: colors.muted, fontFamily: undefined }}>{`  ${new Date(s.since).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })}`}</Text> : null}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {s.items.map((i) => (
              <View key={i.label} style={{ flexGrow: 1, flexBasis: '45%', backgroundColor: colors.card, borderRadius: 14, padding: 12, gap: 2 }}>
                <Text style={{ fontSize: 12, color: colors.muted, fontWeight: '600' }}>{t(i.label)}</Text>
                <Text style={{ fontFamily: fonts.figure, fontSize: 21, color: i.tone ? TONE[i.tone] : colors.ink, fontVariant: ['tabular-nums'] }}>
                  {show(i)}
                  {i.of ? <Text style={{ fontSize: 13, color: colors.muted }}>{` / ${i.of}`}</Text> : null}
                </Text>
                {i.of ? (
                  <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.line, overflow: 'hidden', marginTop: 3 }}>
                    <View style={{ width: `${Math.min(100, Math.round(((i.value ?? 0) / i.of) * 100))}%`, height: 4, backgroundColor: colors.green }} />
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        </View>
      ))}
      {g && g.officers.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text style={{ fontFamily: fonts.displayMedium, fontSize: 17, color: colors.ink, marginTop: 6 }}>{t('Field officers since we started')}</Text>
          <View style={{ backgroundColor: colors.card, borderRadius: 14, paddingHorizontal: 12 }}>
            <View style={{ flexDirection: 'row', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line }}>
              <Text style={{ flex: 1.3, fontSize: 12, color: colors.muted, fontWeight: '600' }}>{t('Officer')}</Text>
              <Text style={{ flex: 1, fontSize: 12, color: colors.muted, fontWeight: '600', textAlign: 'right' }}>{t('Members')}</Text>
              <Text style={{ flex: 1, fontSize: 12, color: colors.muted, fontWeight: '600', textAlign: 'right' }}>{t('Orders')}</Text>
              {g.money && <Text style={{ flex: 1.4, fontSize: 12, color: colors.muted, fontWeight: '600', textAlign: 'right' }}>{t('Collected')}</Text>}
            </View>
            {g.officers.map((o, k) => (
              <View key={o.name + k} style={[{ flexDirection: 'row', paddingVertical: 10 }, k < g.officers.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.line }]}>
                <Text style={{ flex: 1.3, color: colors.ink, fontWeight: '600' }}>{o.name}</Text>
                <Text style={{ flex: 1, color: colors.ink, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{o.members}</Text>
                <Text style={{ flex: 1, color: colors.ink, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{o.orders}</Text>
                {g.money && <Text style={{ flex: 1.4, color: colors.ink, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{shillings(o.collected_minor ?? 0)}</Text>}
              </View>
            ))}
          </View>
        </View>
      )}
    </ScrollScreen>
  );
}
