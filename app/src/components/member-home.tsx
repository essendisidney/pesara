// The client's Home: one status, the next payment with a big Pay button, the weekly track,
// four picture buttons and the latest activity.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Modal, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { RewardsCard } from '@/components/rewards-card';
import { GoldButton, H, Hero, Money, PayTrack, SoftCard, StatusPill, TaskRow, Tile, shillings } from '@/components/premium';
import type { Summary } from '@/lib/financing';
import { useT } from '@/lib/i18n';
import { dateLocale } from '@/lib/lang-state';
import { supabase } from '@/lib/supabase';
import type { Instalment, StockRequest } from '@/lib/types';
import { colors } from '@/theme';

type Inst = Instalment & { request_id: string };

const day = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(iso + 'T00:00').toLocaleDateString(dateLocale(), opts);

export function MemberHome({ summary, requests, instalments, savingsMinor, today, part }: {
  summary: Summary; requests: StockRequest[]; instalments: Inst[]; savingsMinor: number; today: string;
  /** 'top' is the green part only (no card around it), for the full-green top of Home; 'rest' is everything under it. */
  part?: 'top' | 'rest';
}) {
  const t = useT();
  const [officer, setOfficer] = useState<{ name: string; phone: string } | null>(null);
  const [last, setLast] = useState<{ amount_minor: number; reference: string | null; received_at: string } | null>(null);

  useEffect(() => {
    supabase.rpc('my_officer').then(({ data }) => setOfficer((data as { name: string; phone: string } | null) ?? null));
    const ids = requests.map((r) => r.id);
    if (ids.length) {
      supabase.from('stock_payments').select('amount_minor, reference, received_at').in('request_id', ids)
        .order('received_at', { ascending: false }).limit(1)
        .then(({ data }) => setLast(((data as typeof last[]) ?? [])[0] ?? null));
    }
  }, [requests]);

  const next = summary.next;
  const order = next ? requests.find((r) => r.id === next.requestId) : null;
  const own = next ? instalments.filter((i) => i.request_id === next.requestId).sort((a, b) => a.seq - b.seq) : [];
  const firstOpen = own.findIndex((i) => i.paid_minor < i.amount_minor);
  const steps = own.map((i, k) => ({
    label: day(i.due_date, { day: 'numeric', month: 'short' }),
    state: (i.paid_minor >= i.amount_minor ? 'paid' : i.due_date < today ? 'late' : k === firstOpen ? 'next' : 'todo') as 'paid' | 'late' | 'next' | 'todo',
  }));
  const late = !!next?.overdue;
  const pay = () => next && router.push({ pathname: '/finance/[id]', params: { id: next.requestId } });
  const officerName = officer?.name?.trim() || t('my officer');
  // Same figure as My orders below, so the two never disagree.
  const leftMinor = order?.sale_price_minor != null ? Math.max(0, order.sale_price_minor - order.paid_minor) : 0;
  const weeksPaid = own.filter((i) => i.paid_minor >= i.amount_minor).length;

  // A payment that landed since the member last looked gets a full screen: amount, thanks, and what is left.
  const [celebrate, setCelebrate] = useState(false);
  const seenKey = 'pesara.paidSeen';
  useEffect(() => {
    if (!last) return;
    let seen: string | null = null;
    try { seen = window.localStorage.getItem(seenKey); } catch { /* storage off: show nothing */ return; }
    // First open after this update only remembers the latest payment, so nobody gets an old one celebrated.
    if (seen === null) { try { window.localStorage.setItem(seenKey, last.received_at); } catch { /* fine */ } return; }
    if (last.received_at > seen) setCelebrate(true);
  }, [last]);
  const closeCelebrate = () => {
    setCelebrate(false);
    try { if (last) window.localStorage.setItem(seenKey, last.received_at); } catch { /* fine */ }
  };


  const heroInner = (
    <>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <StatusPill tone={late ? 'bad' : next ? 'good' : 'warn'} label={late ? t('Payment late') : next ? t('On track') : t('No payment due')} />
          {order && <Text style={{ fontSize: 12.5, color: H.soft }} numberOfLines={1}>{t('Duka Stock')} · {order.ref}</Text>}
        </View>
        {next ? (
          <>
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 13.5, color: H.soft }}>
                {late ? t('Was due {date}', { date: day(next.dueDate, { weekday: 'long', day: 'numeric', month: 'long' }) })
                  : t('Next payment · {date}', { date: day(next.dueDate, { weekday: 'long', day: 'numeric', month: 'long' }) })}
              </Text>
              <Money minor={next.amountMinor} size={58} />
              {leftMinor > next.amountMinor && <Text style={{ fontSize: 14, color: H.soft }}>{t('KSh {amount} left on this order', { amount: shillings(leftMinor) })}</Text>}
            </View>
            {steps.length > 1 && <PayTrack steps={steps} />}
            <GoldButton label={t('Pay KSh {amount}', { amount: shillings(next.amountMinor) })} onPress={pay} />
            {late && <Text style={{ fontSize: 12.5, color: H.soft }}>{t('No extra charge for paying late. Pay what you can today.')}</Text>}
          </>
        ) : (
          <>
            <Text style={{ fontSize: 15, color: H.cream, lineHeight: 22 }}>{t('Nothing to pay right now.')}</Text>
            <GoldButton label={t('Get stock')} icon="cart-outline" onPress={() => router.push('/finance')} />
          </>
        )}
    </>
  );

  return (
    <>
      {part !== 'top' && <Modal visible={celebrate && !!last} animationType="fade" onRequestClose={closeCelebrate}>
        <View style={{ flex: 1, backgroundColor: H.gold, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 30, paddingTop: 120, paddingBottom: 48 }}>
          <View style={{ alignItems: 'center', gap: 14 }}>
            <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: H.bg, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="checkmark" size={52} color={H.gold} />
            </View>
            {last && <Money minor={last.amount_minor} size={52} color={H.bg} ksh={H.bg} />}
            <Text style={{ fontSize: 22, fontWeight: '800', color: H.bg, textAlign: 'center' }}>{t('Paid. Asante!')}</Text>
            <Text style={{ fontSize: 16, color: H.bg, opacity: 0.8, textAlign: 'center', lineHeight: 23 }}>
              {next ? (own.length > 1 ? `${t('{n} of {total} weeks done.', { n: weeksPaid, total: own.length })} ` : '')
                + t('Next payment · {date}', { date: day(next.dueDate, { weekday: 'long', day: 'numeric', month: 'long' }) })
                : t('Your order is fully paid. You can get more stock.')}
            </Text>
          </View>
          <View style={{ alignSelf: 'stretch', gap: 10 }}>
            <Pressable accessibilityRole="button" onPress={closeCelebrate}
              style={({ pressed }) => ({ height: 58, borderRadius: 29, backgroundColor: H.bg, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.9 : 1 })}>
              <Text style={{ color: '#fff', fontSize: 17, fontWeight: '800' }}>{t('Done')}</Text>
            </Pressable>
            {last?.reference && <Text style={{ textAlign: 'center', fontSize: 13, color: H.bg, opacity: 0.75 }}>{last.reference}</Text>}
          </View>
        </View>
      </Modal>}
      {part !== 'rest' && (part === 'top' ? <View style={{ gap: 18 }}>{heroInner}</View> : <Hero>{heroInner}</Hero>)}
      {part !== 'top' && <>

      <View style={{ flexDirection: 'row' }}>
        <Tile icon="card-outline" label={t('How to pay')} onPress={() => router.push('/pay')} />
        {officer?.phone
          ? <Tile icon="call-outline" label={t('Call {name}', { name: officerName })} onPress={() => Linking.openURL(`tel:+${officer.phone}`)} />
          : <Tile icon="calculator-outline" label={t('Prices')} onPress={() => router.push('/calculator')} />}
      </View>

      <RewardsCard requests={requests} />

      {(last || savingsMinor > 0) && (
        <SoftCard>
          {last && (
            <TaskRow icon="checkmark" tone="good" title={t('Payment received')} last={!(savingsMinor > 0)}
              sub={`${day(last.received_at.slice(0, 10), { weekday: 'short', day: 'numeric', month: 'short' })}${last.reference ? ` · ${last.reference}` : ''}`}
              right={<Text style={{ fontWeight: '700', fontSize: 15, color: colors.ink, fontVariant: ['tabular-nums'] }}>{shillings(last.amount_minor)}</Text>} />
          )}
          {savingsMinor > 0 && (
            <TaskRow icon="wallet-outline" tone="gold" title={t('Savings')} sub={t('Withdraw to M-Pesa any time')} last
              right={<Text style={{ fontWeight: '700', fontSize: 15, color: colors.ink, fontVariant: ['tabular-nums'] }}>{shillings(savingsMinor)}</Text>} />
          )}
        </SoftCard>
      )}
      </>}
    </>
  );
}
