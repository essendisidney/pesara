// The officer's day on Home: collected against still to collect, filter chips, and the visit list with
// Call, Promise (the client names a day) and Collect.
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import { Chip, DarkButton, GoldButton, H, Hero, IconButton, Money, SoftCard, shillings } from '@/components/premium';
import { OutboxBanner } from '@/components/outbox-banner';
import { ErrorText } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { dateLocale } from '@/lib/lang-state';
import { supabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';

type Visit = {
  request_id: string; ref: string; member_name: string | null; member_phone: string; officer_name: string | null;
  next_due_date: string | null; days_late: number; amount_minor: number; late: boolean; promised_for: string | null;
};
type Day = { today: string; collected_today_minor: number; to_collect_minor: number; late: number; due_today: number; visits: Visit[] };

const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const nextFriday = (iso: string) => { const d = new Date(iso + 'T00:00'); const k = (5 - d.getDay() + 7) % 7 || 7; d.setDate(d.getDate() + k); return d.toISOString().slice(0, 10); };

export function OfficerToday({ showOfficer = false }: { showOfficer?: boolean }) {
  const t = useT();
  const [day, setDay] = useState<Day | null>(null);
  const [filter, setFilter] = useState<'all' | 'late' | 'today'>('all');
  const [promising, setPromising] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [paperwork, setPaperwork] = useState(0);

  const load = useCallback(() => {
    supabase.rpc('officer_today').then(({ data }) => setDay((data as Day) ?? null));
    supabase.rpc('officer_paperwork').then(({ data }) => setPaperwork(Array.isArray(data) ? data.length : 0));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function promise(v: Visit, date: string) {
    setError(null);
    const { error: e } = await supabase.rpc('record_promise', { p_request: v.request_id, p_date: date, p_amount_minor: v.amount_minor || null, p_note: null });
    if (e) return setError(friendlyError(e));
    setPromising(null);
    load();
  }

  if (!day) return null;
  const total = day.collected_today_minor + day.to_collect_minor;
  const share = total > 0 ? day.collected_today_minor / total : 0;
  const list = day.visits.filter((v) => filter === 'all' || (filter === 'late' ? v.late : !v.late));
  const shown = showAll ? list : list.slice(0, 5);
  const fmt = (iso: string) => new Date(iso + 'T00:00').toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' });

  return (
    <>
      <Hero>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 13, color: H.soft }}>{t('Collected today')}</Text>
            <Money minor={day.collected_today_minor} size={34} />
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <Text style={{ fontSize: 12.5, color: H.soft }}>{t('Still to collect')}</Text>
            <Text style={{ fontFamily: fonts.display, fontSize: 19, color: H.gold, fontVariant: ['tabular-nums'] }}>{shillings(day.to_collect_minor)}</Text>
          </View>
        </View>
        <View style={{ height: 8, borderRadius: 99, backgroundColor: 'rgba(248,246,239,0.14)' }}>
          <View style={{ width: `${Math.round(share * 100)}%`, height: 8, borderRadius: 99, backgroundColor: H.gold }} />
        </View>
        <Text style={{ fontSize: 12.5, color: H.soft }}>
          {day.visits.length === 0 ? t('Nobody due or late today.') : t('{late} late · {today} due today', { late: day.late, today: day.due_today })}
        </Text>
      </Hero>

      <OutboxBanner />

      {paperwork > 0 && (
        <Pressable onPress={() => router.push('/officer/paperwork')} accessibilityRole="button"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: colors.yellowSoft, opacity: pressed ? 0.85 : 1 })}>
          <Ionicons name="document-text-outline" size={22} color={colors.warnText} />
          <Text style={{ flex: 1, color: colors.ink, fontWeight: '700' }}>
            {paperwork === 1 ? t('1 order needs its agreement or receipt') : t('{n} orders need their agreement or receipt', { n: paperwork })}
          </Text>
          <Text style={{ color: colors.green, fontWeight: '800' }}>{t('Fix')}</Text>
        </Pressable>
      )}

      {day.visits.length > 0 && (
        <>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Chip label={t('All')} count={day.visits.length} on={filter === 'all'} onPress={() => setFilter('all')} />
            <Chip label={t('Late')} count={day.late} danger on={filter === 'late'} onPress={() => setFilter('late')} />
            <Chip label={t('Today')} count={day.due_today} on={filter === 'today'} onPress={() => setFilter('today')} />
          </View>
          <SoftCard>
            {shown.map((v, i) => {
              const name = v.member_name ?? v.member_phone;
              const tag = v.promised_for ? t('Promised {date}', { date: fmt(v.promised_for) }) : v.late ? t('Late') : t('Today');
              const tagStyle = v.promised_for ? ['#FFF3DA', '#7A5000'] : v.late ? ['#FCE9E6', '#8E1F18'] : ['#E6F3EC', '#1E5E3A'];
              return (
                <View key={v.request_id} style={[{ paddingVertical: 10, gap: 8 }, i < shown.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.line }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#EEF3F0', alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ fontFamily: fonts.display, color: colors.green, fontSize: 16 }}>{name.slice(0, 1).toUpperCase()}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                        <Text style={{ fontWeight: '600', fontSize: 14.5, color: colors.ink }} numberOfLines={1}>{name}</Text>
                        <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99, backgroundColor: tagStyle[0] }}>
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: tagStyle[1] }}>{tag}</Text>
                        </View>
                      </View>
                      <Text style={{ fontSize: 12.5, color: v.late ? colors.danger : colors.muted }}>
                        KSh {shillings(v.amount_minor)}{v.late ? ` · ${t('{n} days late', { n: v.days_late })}` : ''}{showOfficer && v.officer_name ? ` · ${v.officer_name}` : ''}
                      </Text>
                    </View>
                    <IconButton icon="call-outline" label={t('Call {name}', { name })} onPress={() => Linking.openURL(`tel:+${v.member_phone}`)} />
                    {!showOfficer && <IconButton icon="cash-outline" label={t('Hand in a repayment from {name}', { name })} onPress={() => router.push('/officer/collect')} />}
                    <DarkButton label={t('Promise')} ghost onPress={() => setPromising(promising === v.request_id ? null : v.request_id)} />
                  </View>
                  {promising === v.request_id && (
                    <View style={{ gap: 6 }}>
                      <Text style={{ fontSize: 13, color: colors.muted }}>{t('When will {name} pay?', { name: name.split(' ')[0] })}</Text>
                      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                        <Chip label={t('Tomorrow')} onPress={() => promise(v, addDays(day.today, 1))} />
                        <Chip label={t('In 3 days')} onPress={() => promise(v, addDays(day.today, 3))} />
                        <Chip label={t('Friday')} onPress={() => promise(v, nextFriday(day.today))} />
                        <Chip label={t('In a week')} onPress={() => promise(v, addDays(day.today, 7))} />
                      </View>
                      {error && <ErrorText>{error}</ErrorText>}
                    </View>
                  )}
                </View>
              );
            })}
            {list.length > 5 && (
              <Pressable accessibilityRole="button" onPress={() => setShowAll(!showAll)} style={{ paddingVertical: 12 }}>
                <Text style={{ color: colors.green, fontWeight: '700' }}>{showAll ? t('Show fewer') : t('See all {n}', { n: list.length })}</Text>
              </Pressable>
            )}
          </SoftCard>
        </>
      )}
      <GoldButton label={t('New client')} icon="person-add-outline" onPress={() => router.push('/officer/new-client')} />
    </>
  );
}
