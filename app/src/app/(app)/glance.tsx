import { Redirect, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';

import { Body, ErrorText, Loading, ScrollScreen } from '@/components/ui';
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
type Day = { day: string; in_minor: number };

/** A ring for a number against its target (web draws it with a conic gradient; phones get a bar). */
function Ring({ value, of, label, color }: { value: number; of: number; label: string; color: string }) {
  const pct = Math.min(1, of ? value / of : 0);
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 6 }}>
      <View style={[{ width: 108, height: 108, borderRadius: 54, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.line },
        Platform.OS === 'web' ? ({ backgroundImage: `conic-gradient(${color} ${pct * 360}deg, ${colors.line} 0deg)` } as object) : null]}>
        <View style={{ width: 86, height: 86, borderRadius: 43, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.figure, fontSize: 24, color: colors.ink }}>{String(value)}</Text>
          <Text style={{ fontSize: 11, color: colors.muted }}>{`of ${of}`}</Text>
        </View>
      </View>
      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.ink }}>{label}</Text>
    </View>
  );
}

// Every key number of the business on one screen, live from the books.
export default function AtAGlance() {
  const t = useT();
  const { profile } = useAuth();
  const [g, setG] = useState<Glance | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState<Day[] | null>(null);
  const [all, setAll] = useState(false);
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('at_a_glance');
    if (e) return setError(friendlyError(e));
    setError(null); setG(data as Glance);
    supabase.rpc('money_in_by_day').then(({ data: d }) => setDays((d as Day[] | null) ?? null));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  if (profile && profile.role !== 'admin' && profile.role !== 'operations') return <Redirect href="/" />;

  const find = (section: string, label: string) => g?.sections.find((x) => x.title === section)?.items.find((i) => i.label === label);
  const show = (i: Item) => i.value == null ? '–' : i.money ? `KSh ${shillings(i.value)}` : i.pct ? `${i.value}%` : i.value.toLocaleString('en-KE');

  return (
    <ScrollScreen title={t('At a glance')} onRefresh={load} top={g ? (() => {
      const owed = find('Repayments', 'Owed to Pesara');
      const max = Math.max(1, ...(days ?? []).map((d) => Number(d.in_minor)));
      return (
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ color: '#C9D6D2', fontSize: 13 }}>{owed?.value != null ? t('Owed to Pesara now') : t('Orders being repaid')}</Text>
            <Text style={{ color: '#C8F169', fontSize: 12, fontWeight: '700', backgroundColor: 'rgba(200,241,105,0.16)', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 3 }}>
              {t('Live · {time}', { time: new Date(g.as_of).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' }) })}
            </Text>
          </View>
          <Text style={{ color: '#fff', fontFamily: fonts.figure, fontSize: 42, lineHeight: 46 }} numberOfLines={1} adjustsFontSizeToFit>
            {owed?.value != null ? `KSh ${shillings(owed.value)}` : String(find('Orders', 'Being repaid')?.value ?? '–')}
          </Text>
          {days && days.length > 0 && (
            <>
              <Text style={{ color: '#C9D6D2', fontSize: 13 }}>{t('Money in, last 7 days')}</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {days.map((d, k) => (
                  <View key={d.day} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
                    <View style={{ height: 64, width: '100%', justifyContent: 'flex-end' }}>
                      <View style={{ height: Math.max(4, Math.round((Number(d.in_minor) / max) * 64)), borderRadius: 7, backgroundColor: k === days.length - 1 ? '#C8F169' : 'rgba(255,255,255,0.28)' }} />
                    </View>
                    <Text style={{ color: '#C9D6D2', fontSize: 11 }}>{new Date(d.day + 'T00:00').toLocaleDateString('en-KE', { weekday: 'short' })}</Text>
                  </View>
                ))}
              </View>
            </>
          )}
        </View>
      );
    })() : undefined}>
      {error && <ErrorText>{error}</ErrorText>}
      {!g && !error && <Loading />}
      {g && (() => {
        const since = g.sections.find((x) => x.since);
        const paid = find(since?.title ?? '', 'Paid out')?.value;
        const repaid = find(since?.title ?? '', 'Repaid')?.value;
        const earned = (find(since?.title ?? '', 'Markup and processing fees')?.value ?? null) != null
          ? Number(find(since?.title ?? '', 'Markup and processing fees')?.value ?? 0) + Number(find(since?.title ?? '', 'Registration and monthly fees')?.value ?? 0) : null;
        const share = paid ? Math.min(1, Number(repaid ?? 0) / Number(paid)) : 0;
        const wk = find('Orders', 'This week'); const mo = find('Orders', 'This month');
        const attention = [
          { label: t('Clients late'), item: find('Repayments', 'Clients late'), tone: colors.danger },
          { label: t('Not signed'), item: find('Orders', 'Not signed'), tone: colors.danger },
          { label: t('Missing ID'), item: find('Members', 'Missing ID'), tone: '#B7791F' },
        ];
        return (
          <>
            {since && paid != null && (
              <View style={{ backgroundColor: colors.card, borderRadius: 22, padding: 16, gap: 10 }}>
                <Text style={{ fontSize: 15, fontWeight: '800', color: colors.ink }}>
                  {`${t('Since we started')}${since.since ? ` · ${new Date(since.since).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' })}` : ''}`}
                </Text>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  {[{ l: t('Paid out'), v: paid }, { l: t('Repaid'), v: repaid }, { l: t('Earned'), v: earned }].map((x, k) => (
                    <View key={x.l} style={{ alignItems: k === 0 ? 'flex-start' : k === 1 ? 'center' : 'flex-end' }}>
                      <Text style={{ fontSize: 12, color: colors.muted }}>{x.l}</Text>
                      <Text style={{ fontFamily: fonts.figure, fontSize: 21, color: k === 2 ? colors.good : colors.ink }}>{x.v == null ? '–' : shillings(Number(x.v))}</Text>
                    </View>
                  ))}
                </View>
                <View style={{ height: 10, borderRadius: 5, backgroundColor: colors.line, overflow: 'hidden' }}>
                  <View style={{ width: `${Math.round(share * 100)}%`, height: 10, backgroundColor: colors.green }} />
                </View>
                <Text style={{ fontSize: 12.5, color: colors.muted }}>
                  {t('{pct}% of what went out has come back · {o} orders · {m} members', { pct: Math.round(share * 100), o: find(since.title, 'Orders')?.value ?? 0, m: find(since.title, 'Members')?.value ?? 0 })}
                </Text>
              </View>
            )}
            {wk?.of && mo?.of && (
              <View style={{ backgroundColor: colors.card, borderRadius: 22, padding: 16, gap: 12 }}>
                <Text style={{ fontSize: 15, fontWeight: '800', color: colors.ink }}>{t('Orders against target')}</Text>
                <View style={{ flexDirection: 'row' }}>
                  <Ring value={Number(wk.value ?? 0)} of={wk.of} label={t('This week')} color={colors.green} />
                  <Ring value={Number(mo.value ?? 0)} of={mo.of} label={t('This month')} color={colors.good} />
                </View>
              </View>
            )}
            <Text style={{ fontSize: 15, fontWeight: '800', color: colors.ink, paddingHorizontal: 4 }}>{t('Needs attention')}</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {attention.map((a) => {
                const v = Number(a.item?.value ?? 0);
                return (
                  <View key={a.label} style={{ flex: 1, backgroundColor: colors.card, borderRadius: 18, padding: 12, gap: 4 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: v > 0 ? a.tone : colors.good }} />
                      <Text style={{ fontSize: 12, color: colors.muted }} numberOfLines={1}>{a.label}</Text>
                    </View>
                    <Text style={{ fontFamily: fonts.figure, fontSize: 26, color: v > 0 ? a.tone : colors.ink }}>{String(v)}</Text>
                  </View>
                );
              })}
            </View>
            <Pressable onPress={() => setAll(!all)} accessibilityRole="button" hitSlop={6}>
              <Text style={{ color: colors.green, fontWeight: '800', paddingHorizontal: 4, paddingTop: 4 }}>{all ? t('Hide all the numbers') : t('See all the numbers')}</Text>
            </Pressable>
          </>
        );
      })()}
      {all && g?.sections.map((s) => (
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
