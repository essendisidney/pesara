// The officer's day on Home: collected against still to collect, filter chips, and the visit list with
// Call, Promise (the client names a day) and Collect.
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import { Chip, H, Hero, IconButton, SoftCard, shillings } from '@/components/premium';
import { Bar, BigMoney } from '@/components/fx';
import { OrderNotes } from '@/components/order-notes';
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
type Loc = { member_id: string; phone: string; lat: number | null; lng: number | null; daily_sales_minor?: number; no_shop?: boolean };
type Day = { today: string; collected_today_minor: number; to_collect_minor: number; late: number; due_today: number; visits: Visit[] };

// Straight-line distance in km between two points (good enough to order a walking or boda route).
const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const position = () => new Promise<{ lat: number; lng: number }>((ok, no) => {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return no(new Error('no gps'));
  navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), no, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
});
const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const nextFriday = (iso: string) => { const d = new Date(iso + 'T00:00'); const k = (5 - d.getDay() + 7) % 7 || 7; d.setDate(d.getDate() + k); return d.toISOString().slice(0, 10); };

export function OfficerToday({ showOfficer = false, part }: { showOfficer?: boolean; part?: 'top' | 'rest' }) {
  const t = useT();
  const [day, setDay] = useState<Day | null>(null);
  const [promising, setPromising] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [paperwork, setPaperwork] = useState(0);
  const [leads, setLeads] = useState(0);
  const [more, setMore] = useState<string | null>(null);
  const [locs, setLocs] = useState<Record<string, Loc>>({});
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [nearest, setNearest] = useState(false);
  const [locMsg, setLocMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    supabase.rpc('officer_today').then(({ data }) => setDay((data as Day) ?? null));
    supabase.rpc('officer_paperwork').then(({ data }) => setPaperwork(Array.isArray(data) ? data.length : 0));
    supabase.rpc('my_leads', { p_days: 30 }).then(({ data }) => setLeads(Array.isArray(data) ? (data as { status: string }[]).filter((l) => l.status === 'new').length : 0));
    supabase.rpc('my_client_locations').then(({ data }) => {
      const m: Record<string, Loc> = {};
      for (const x of (data as Loc[] | null) ?? []) m[x.phone] = x;
      setLocs(m);
    });
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function promise(v: Visit, date: string) {
    setError(null);
    const { error: e } = await supabase.rpc('record_promise', { p_request: v.request_id, p_date: date, p_amount_minor: v.amount_minor || null, p_note: null });
    if (e) return setError(friendlyError(e));
    setPromising(null);
    load();
  }

  async function goNearest() {
    setLocMsg(null);
    if (nearest) return setNearest(false);
    try { setHere(await position()); setNearest(true); }
    catch { setLocMsg(t('Turn on location to sort by distance.')); }
  }
  async function saveHere(v: Visit) {
    setLocMsg(null);
    const l = locs[v.member_phone];
    if (!l) return setLocMsg(t('This client has no duka details yet.'));
    try {
      const p = await position();
      const { error: e } = await supabase.rpc('save_duka_location', { p_member: l.member_id, p_lat: p.lat, p_lng: p.lng });
      if (e) return setLocMsg(friendlyError(e));
      setLocs({ ...locs, [v.member_phone]: { ...l, lat: p.lat, lng: p.lng } });
      setLocMsg(t('Duka location saved.'));
    } catch { setLocMsg(t('Turn on location, stand at the duka, try again.')); }
  }

  if (!day) return null;
  const total = day.collected_today_minor + day.to_collect_minor;
  const share = total > 0 ? day.collected_today_minor / total : 0;
  const filtered = day.visits;
  const at = (v: Visit) => { const l = locs[v.member_phone]; return l && l.lat != null && l.lng != null ? { lat: Number(l.lat), lng: Number(l.lng) } : null; };
  // Nearest first: from where the officer stands, always go to the closest client not yet visited.
  const list = (() => {
    if (!nearest || !here) return filtered;
    const left = filtered.filter((v) => at(v)); const out: Visit[] = []; let cur = here;
    while (left.length) {
      let best = 0;
      left.forEach((v, k) => { if (km(cur, at(v)!) < km(cur, at(left[best])!)) best = k; });
      const [v] = left.splice(best, 1); out.push(v); cur = at(v)!;
    }
    return [...out, ...filtered.filter((v) => !at(v))];
  })();
  const shown = showAll ? list : list.slice(0, 5);
  const fmt = (iso: string) => new Date(iso + 'T00:00').toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' });

  const tile = (n: string, label: string, lime?: boolean) => (
    <View style={{ flex: 1, backgroundColor: lime ? H.gold : 'rgba(0,0,0,0.18)', borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12, gap: 2 }}>
      <Text style={{ fontFamily: fonts.figure, fontSize: 22, color: lime ? H.bg : H.cream, fontVariant: ['tabular-nums'] }}>{n}</Text>
      <Text style={{ fontSize: 12, color: lime ? H.bg : H.soft }} numberOfLines={1}>{label}</Text>
    </View>
  );
  const top = (
    <>
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 14, color: H.soft }}>{t('Collected today')}</Text>
          <BigMoney minor={day.collected_today_minor} size={46} />
          <Text style={{ fontSize: 14, color: H.gold }}>
            {day.visits.length === 0 ? t('Nobody due or late today.') : t('KSh {amount} still to collect', { amount: shillings(day.to_collect_minor) })}
          </Text>
        </View>
        <Bar done={share} total={1} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {tile(String(day.visits.length), t('To visit'), day.visits.length > 0)}
          {tile(String(day.due_today), t('Due today'))}
          {tile(String(day.late), t('Late'))}
        </View>
    </>
  );

  return (
    <>
      {part !== 'rest' && (part === 'top' ? <View style={{ gap: 16 }}>{top}</View> : <Hero>{top}</Hero>)}
      {part !== 'top' && <>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable accessibilityRole="button" onPress={() => router.push('/officer/new-client')}
          style={({ pressed }) => ({ flex: 1, height: 54, borderRadius: 27, backgroundColor: H.gold, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: pressed ? 0.9 : 1 })}>
          <Ionicons name="person-add-outline" size={19} color={H.bg} />
          <Text style={{ color: H.bg, fontWeight: '800', fontSize: 15 }}>{t('New client')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.push('/officer/collect')}
          style={({ pressed }) => ({ flex: 1, height: 54, borderRadius: 27, backgroundColor: colors.green, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: pressed ? 0.9 : 1 })}>
          <Ionicons name="cash-outline" size={19} color={H.gold} />
          <Text style={{ color: H.gold, fontWeight: '800', fontSize: 15 }}>{t('Record payment')}</Text>
        </Pressable>
      </View>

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
      {(() => {
        const n = Object.values(locs).filter((l) => !l.no_shop && !Number(l.daily_sales_minor)).length;
        return n > 0 && (
          <Pressable onPress={() => router.push('/officer/sales')} accessibilityRole="button"
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: colors.yellowSoft, opacity: pressed ? 0.85 : 1 })}>
            <Ionicons name="storefront-outline" size={22} color={colors.warnText} />
            <Text style={{ flex: 1, color: colors.ink, fontWeight: '700' }}>
              {n === 1 ? t('1 client needs their sales a day') : t('{n} clients need their sales a day', { n })}
            </Text>
            <Text style={{ color: colors.green, fontWeight: '800' }}>{t('Add')}</Text>
          </Pressable>
        );
      })()}
      {leads > 0 && (
        <Pressable onPress={() => router.push('/officer/leads')} accessibilityRole="button"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: colors.greenSoft, opacity: pressed ? 0.85 : 1 })}>
          <Ionicons name="globe-outline" size={22} color={colors.good} />
          <Text style={{ flex: 1, color: colors.ink, fontWeight: '700' }}>
            {leads === 1 ? t('1 new client from the website') : t('{n} new clients from the website', { n: leads })}
          </Text>
          <Text style={{ color: colors.green, fontWeight: '800' }}>{t('Call')}</Text>
        </Pressable>
      )}

      {day.visits.length > 0 && (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ fontSize: 18, fontWeight: '700', color: colors.ink }}>{t("Today's visits")}</Text>
            <Chip label={t('Nearest first')} on={nearest} onPress={goNearest} />
          </View>
          {locMsg && <Text style={{ color: colors.muted, fontSize: 13 }}>{locMsg}</Text>}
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
                        KSh {shillings(v.amount_minor)}{v.late ? ` · ${t('{n} days late', { n: v.days_late })}` : ''}{showOfficer && v.officer_name ? ` · ${v.officer_name}` : ''}{here && at(v) ? ` · ${km(here, at(v)!).toFixed(1)} km` : ''}
                      </Text>
                    </View>
                  </View>
                  {/* Buttons get their own row, so the name and amount keep the full width on a small phone. */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 50, flexWrap: 'wrap' }}>
                    <IconButton icon="call-outline" label={t('Call {name}', { name })} onPress={() => Linking.openURL(`tel:+${v.member_phone}`)} />
                    <IconButton icon="ellipsis-horizontal" label={t('More for {name}', { name })} onPress={() => setMore(more === v.request_id ? null : v.request_id)} />
                  </View>
                  {more === v.request_id && (
                    <View style={{ gap: 10, padding: 12, borderRadius: 14, backgroundColor: '#F4F7F3' }}>
                      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                        {!showOfficer && <Chip label={t('Record a payment')} onPress={() => router.push('/officer/collect')} />}
                        <Chip label={t('Promise')} on={promising === v.request_id} onPress={() => setPromising(promising === v.request_id ? null : v.request_id)} />
                        {at(v) && <Chip label={t('Directions')} onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${at(v)!.lat},${at(v)!.lng}`)} />}
                        <Chip label={at(v) ? t('Update duka location') : t('Save duka location here')} onPress={() => saveHere(v)} />
                      </View>
                      <OrderNotes requestId={v.request_id} />
                    </View>
                  )}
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
      <Pressable onPress={() => router.push('/officer')} accessibilityRole="button" style={{ paddingVertical: 8 }}>
        <Text style={{ color: colors.green, fontWeight: '700', fontSize: 15 }}>{t('More tools')}</Text>
      </Pressable>
      </>}
    </>
  );
}
