// The client's Home in the new look: what is left to pay (hide-able, counting up), round shortcuts,
// the next payment with a Pay button, savings and paid-so-far tiles, and the latest activity.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Modal, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { RewardsCard } from '@/components/rewards-card';
import { SavingsCard } from '@/components/savings-card';
import { BigMoney, Bar, HideButton, PaidScreen, Shortcut, useKsh } from '@/components/fx';
import { GoldButton, H, Hero, StatusPill } from '@/components/premium';
import type { Summary } from '@/lib/financing';
import { useT } from '@/lib/i18n';
import { dateLocale } from '@/lib/lang-state';
import { supabase } from '@/lib/supabase';
import type { Instalment, StockRequest } from '@/lib/types';
import { colors, fonts } from '@/theme';

type Inst = Instalment & { request_id: string };
type Entry = { at: string; kind: 'financed' | 'payment' | 'fee' | 'savings' | 'refund'; ref: string; counterparty: string; amount_minor: number };

const day = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(iso + 'T00:00').toLocaleDateString(dateLocale(), opts);

export function MemberHome({ summary, requests, instalments, savingsMinor, today, part, memberId, onChanged }: {
  summary: Summary; requests: StockRequest[]; instalments: Inst[]; savingsMinor: number; today: string;
  memberId?: string; onChanged?: () => void;
  /** 'top' is the green part only, for the full-green top of Home; 'rest' is everything under it. */
  part?: 'top' | 'rest';
}) {
  const t = useT();
  const ksh = useKsh();
  const [officer, setOfficer] = useState<{ name: string; phone: string } | null>(null);
  const [last, setLast] = useState<{ amount_minor: number; reference: string | null; received_at: string } | null>(null);
  const [feed, setFeed] = useState<Entry[]>([]);
  const [savingsOpen, setSavingsOpen] = useState(false);

  useEffect(() => {
    if (part === 'top') return;
    supabase.rpc('my_officer').then(({ data }) => setOfficer((data as { name: string; phone: string } | null) ?? null));
    supabase.from('member_activity').select('at, kind, ref, counterparty, amount_minor').order('at', { ascending: false }).limit(4)
      .then(({ data }) => setFeed((data as Entry[]) ?? []));
    const ids = requests.map((r) => r.id);
    if (ids.length) {
      supabase.from('stock_payments').select('amount_minor, reference, received_at').in('request_id', ids)
        .order('received_at', { ascending: false }).limit(1)
        .then(({ data }) => setLast(((data as typeof last[]) ?? [])[0] ?? null));
    }
  }, [requests, part]);

  const next = summary.next;
  const order = next ? requests.find((r) => r.id === next.requestId) : null;
  const own = next ? instalments.filter((i) => i.request_id === next.requestId).sort((a, b) => a.seq - b.seq) : [];
  const late = !!next?.overdue;
  const leftMinor = order?.sale_price_minor != null ? Math.max(0, order.sale_price_minor - order.paid_minor) : 0;
  const weeksPaid = own.filter((i) => i.paid_minor >= i.amount_minor).length;
  const payNow = () => (next ? router.push({ pathname: '/pay-now', params: { id: next.requestId } }) : router.push('/pay'));
  const longDate = (iso: string) => day(iso, { weekday: 'long', day: 'numeric', month: 'long' });

  // A payment that landed since the member last looked gets the full "Paid" screen.
  const [celebrate, setCelebrate] = useState(false);
  const seenKey = 'pesara.paidSeen';
  useEffect(() => {
    if (!last) return;
    let seen: string | null = null;
    try { seen = window.localStorage.getItem(seenKey); } catch { return; }
    if (seen === null) { try { window.localStorage.setItem(seenKey, last.received_at); } catch { /* fine */ } return; }
    if (last.received_at > seen) setCelebrate(true);
  }, [last]);
  const closeCelebrate = () => {
    setCelebrate(false);
    try { if (last) window.localStorage.setItem(seenKey, last.received_at); } catch { /* fine */ }
  };

  const top = (
      <View style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <StatusPill tone={late ? 'bad' : next ? 'good' : 'warn'} label={late ? t('Payment late') : next ? t('On track') : t('No payment due')} />
          <HideButton />
        </View>
        {next ? (
          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 14, color: H.soft }}>{t('Left to pay on your stock')}</Text>
            <BigMoney minor={leftMinor || next.amountMinor} size={52} />
            {own.length > 1 && (
              <View style={{ gap: 8, marginTop: 6 }}>
                <Bar done={weeksPaid} total={own.length} />
                <Text style={{ fontSize: 13, color: H.soft }}>{t('{n} of {total} weekly payments done', { n: weeksPaid, total: own.length })}</Text>
              </View>
            )}
          </View>
        ) : (
          <View style={{ gap: 14 }}>
            <Text style={{ fontSize: 15, color: H.cream, lineHeight: 22 }}>{t('Nothing to pay right now.')}</Text>
            <GoldButton label={t('Get stock')} icon="cart-outline" onPress={() => router.push('/finance')} />
          </View>
        )}
      </View>
  );
  if (part === 'top') return top;

  const feedLine = (e: Entry) => {
    const map = {
      payment: { icon: 'arrow-down' as const, title: t('Payment'), lime: true },
      fee: { icon: 'receipt-outline' as const, title: t('Fee paid'), lime: true },
      savings: { icon: 'add' as const, title: t('Saved'), lime: false },
      financed: { icon: 'cube-outline' as const, title: t('Stock bought'), lime: false },
      refund: { icon: 'arrow-undo-outline' as const, title: t('Refund'), lime: false },
    }[e.kind] ?? { icon: 'ellipse-outline' as const, title: e.kind, lime: false };
    return (
      <View key={`${e.at}-${e.ref}-${e.kind}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: map.lime ? H.gold : colors.greenSoft }}>
          <Ionicons name={map.icon} size={20} color={colors.green} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: colors.ink }}>{map.title}</Text>
          <Text style={{ fontSize: 13, color: colors.muted }} numberOfLines={1}>{`${new Date(e.at).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' })} · ${e.ref}`}</Text>
        </View>
        <Text style={{ fontSize: 15, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] }}>{ksh(e.amount_minor)}</Text>
      </View>
    );
  };

  return (
    <>
      {!part && <Hero>{top}</Hero>}
      <Modal visible={celebrate && !!last} animationType="slide" onRequestClose={closeCelebrate}>
        {last && <PaidScreen amountMinor={last.amount_minor} reference={last.reference}
          rows={next ? [{ label: t('Left to pay'), value: ksh(leftMinor) }, { label: t('Next payment'), value: day(next.dueDate, { weekday: 'short', day: 'numeric', month: 'short' }) }] : []}
          done={weeksPaid} total={own.length > 1 ? own.length : undefined}
          note={next ? t('Paying on time raises how much stock you can order next time.') : t('Your order is fully paid. You can get more stock.')}
          onDone={closeCelebrate} />}
      </Modal>
      {!!memberId && (
        <Modal visible={savingsOpen} transparent animationType="slide" onRequestClose={() => setSavingsOpen(false)}>
          <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' }} onPress={() => setSavingsOpen(false)} />
          <View style={{ backgroundColor: colors.paper, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 36 }}>
            <SavingsCard memberId={memberId} balance={savingsMinor} onChanged={() => { onChanged?.(); }} />
          </View>
        </Modal>
      )}

      <View style={{ flexDirection: 'row', gap: 6, paddingTop: 2 }}>
        <Shortcut icon="arrow-down" label={t('Pay')} primary onPress={payNow} />
        <Shortcut icon="cube-outline" label={t('Get stock')} onPress={() => router.push('/finance')} />
        <Shortcut icon="list-outline" label={t('Statement')} onPress={() => router.push('/activity')} />
        {officer?.phone
          ? <Shortcut icon="call-outline" label={t('Officer')} onPress={() => Linking.openURL(`tel:+${officer.phone}`)} />
          : <Shortcut icon="help-circle-outline" label={t('How to pay')} onPress={() => router.push('/pay')} />}
      </View>

      {next && (
        <Pressable accessibilityRole="button" onPress={payNow}
          style={({ pressed }) => ({ backgroundColor: colors.card, borderRadius: 20, padding: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, opacity: pressed ? 0.92 : 1 })}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ fontSize: 13, color: late ? colors.danger : colors.muted, fontWeight: late ? '700' : '400' }}>
              {late ? t('Was due {date}', { date: longDate(next.dueDate) }) : t('Next payment · {date}', { date: longDate(next.dueDate) })}
            </Text>
            <Text style={{ fontFamily: fonts.figure, fontSize: 26, color: colors.ink, fontVariant: ['tabular-nums'] }}>{ksh(next.amountMinor)}</Text>
          </View>
          <View style={{ backgroundColor: colors.green, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 12 }}>
            <Text style={{ color: H.gold, fontWeight: '800', fontSize: 15 }}>{t('Pay now')}</Text>
          </View>
        </Pressable>
      )}
      {late && <Text style={{ fontSize: 13, color: colors.muted, marginTop: -6 }}>{t('No extra charge for paying late. Pay what you can today.')}</Text>}

      {(order || savingsMinor > 0) && (
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Pressable accessibilityRole="button" disabled={!memberId || savingsMinor <= 0} onPress={() => setSavingsOpen(true)}
            style={({ pressed }) => ({ flex: 1, backgroundColor: H.gold, borderRadius: 20, padding: 14, gap: 4, opacity: pressed ? 0.9 : 1 })}>
            <Text style={{ fontSize: 13, color: colors.green }}>{t('Savings')}</Text>
            <Text style={{ fontFamily: fonts.figure, fontSize: 22, color: colors.green, fontVariant: ['tabular-nums'] }}>{ksh(savingsMinor)}</Text>
            {!!memberId && savingsMinor > 0 && <Text style={{ fontSize: 12.5, color: colors.green, fontWeight: '700' }}>{t('Withdraw')} ›</Text>}
          </Pressable>
          {order && (
            <View style={{ flex: 1, backgroundColor: colors.card, borderRadius: 20, padding: 14, gap: 4 }}>
              <Text style={{ fontSize: 13, color: colors.muted }}>{t('Paid so far')}</Text>
              <Text style={{ fontFamily: fonts.figure, fontSize: 22, color: colors.ink, fontVariant: ['tabular-nums'] }}>{ksh(order.paid_minor)}</Text>
            </View>
          )}
        </View>
      )}

      <RewardsCard requests={requests} />

      {feed.length > 0 && (
        <View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.ink }}>{t('Activity')}</Text>
            <Pressable accessibilityRole="button" onPress={() => router.push('/activity')} hitSlop={8}>
              <Text style={{ color: colors.green, fontWeight: '700' }}>{t('See all')}</Text>
            </Pressable>
          </View>
          {feed.map(feedLine)}
        </View>
      )}
    </>
  );
}
