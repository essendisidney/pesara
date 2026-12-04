import { TopSkeleton } from '@/components/top';
import { useEffect, useState } from 'react';
import { Platform, Share, Text, View } from 'react-native';

import { Body, Button, Card, Heading, Loading, Row, ScrollScreen } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { formatDate, formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';

type Rec = {
  name: string | null; member_no: string | null; since: string; orders_completed: number; orders_open: number; written_off: number;
  stock_minor: number; repaid_minor: number; payments: number; on_time: number; late_now_minor: number; streak: number; as_of: string; check_code: string;
};
type Sadaqah = { given_minor: number; givers: number; this_month_minor: number; paid_out_minor: number; mine_minor: number; recipients: string[] };

// The member's Pesara record, to keep or show a supplier, landlord or lender. Staff can confirm it with the check code.
export default function MyRecord() {
  const t = useT();
  const [r, setR] = useState<Rec | null>(null);
  const [s, setS] = useState<Sadaqah | null>(null);
  useEffect(() => {
    supabase.rpc('my_record').then(({ data }) => setR(data as Rec));
    supabase.rpc('sadaqah_summary').then(({ data }) => setS(data as Sadaqah));
  }, []);
  if (!r) return <ScrollScreen title={t('My Pesara record')} top={<TopSkeleton />}><Loading /></ScrollScreen>;
  const pct = r.payments > 0 ? Math.round((100 * r.on_time) / r.payments) : null;
  const text = [
    t('Pesara record for {name} ({no})', { name: r.name ?? '', no: r.member_no ?? '' }),
    t('Member since {date}', { date: formatDate(r.since) }),
    t('Orders fully repaid: {n}', { n: r.orders_completed }),
    t('Stock bought through Pesara: {amount}', { amount: formatKsh(r.stock_minor) }),
    pct != null ? t('Weekly payments on time: {a} of {b} ({p}%)', { a: r.on_time, b: r.payments, p: pct }) : '',
    t('Check code {code}, made {date}. Pesara staff can confirm it.', { code: r.check_code, date: formatDate(r.as_of) }),
  ].filter(Boolean).join('\n');

  // The limit ladder, the same steps the app uses for orders: 5k first, 15k after one paid off, 30k after two, 50k after four.
  const LADDER = [{ after: 0, k: 5 }, { after: 1, k: 15 }, { after: 2, k: 30 }, { after: 4, k: 50 }];
  const limit = [...LADDER].reverse().find((x) => r.orders_completed >= x.after)?.k ?? 5;
  const reliable = r.orders_completed > 0 && (pct ?? 0) >= 90 && r.late_now_minor === 0;
  const dots = Math.min(12, Math.max(r.streak, 0));
  return (
    <ScrollScreen title={t('My Pesara record')} top={
      <View style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#fff', fontSize: 19, fontWeight: '800' }}>{r.name}</Text>
            <Text style={{ color: '#C9D6D2', fontSize: 13 }}>{`${r.member_no ?? ''} · ${t('member since {date}', { date: formatDate(r.since) })}`}</Text>
          </View>
          <Text style={{ backgroundColor: reliable ? '#C8F169' : 'rgba(255,255,255,0.14)', color: reliable ? '#0A322E' : '#fff', fontWeight: '800', fontSize: 13, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, overflow: 'hidden' }}>
            {reliable ? t('Reliable') : t('Building')}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {Array.from({ length: 12 }).map((_, k) => <View key={k} style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: k < dots ? '#C8F169' : 'rgba(255,255,255,0.2)' }} />)}
        </View>
        <Text style={{ color: '#C9D6D2', fontSize: 13 }}>{r.streak > 0 ? t('{n} weekly payments in a row, all on time', { n: r.streak }) : t('Pay on time each week to build your streak')}</Text>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.15)', paddingTop: 12 }}>
          {[{ l: t('Orders paid off'), v: String(r.orders_completed) }, { l: t('On time'), v: pct == null ? '–' : `${pct}%` }, { l: t('Next order up to'), v: `${limit}k` }].map((x, k) => (
            <View key={x.l}>
              <Text style={{ color: '#C9D6D2', fontSize: 12 }}>{x.l}</Text>
              <Text style={{ color: k === 2 ? '#C8F169' : '#fff', fontFamily: fonts.figure, fontSize: 26 }}>{x.v}</Text>
            </View>
          ))}
        </View>
      </View>
    }>
      <Card style={{ gap: 2 }}>
        <Heading>{t('How your limit grows')}</Heading>
        {LADDER.map((x, k) => {
          const done = r.orders_completed >= x.after;
          return (
            <View key={x.k} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 }}>
              <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? colors.yellow : colors.line }}>
                <Text style={{ color: colors.green, fontWeight: '800' }}>{done ? '✓' : String(k + 1)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: colors.ink, fontSize: 15 }}>{x.after === 0 ? t('First order') : t('After {n} paid off', { n: x.after })}</Text>
                <Text style={{ color: colors.muted, fontSize: 12.5 }}>{t('Up to {amount}', { amount: formatKsh(x.k * 100000) })}</Text>
              </View>
              <Text style={{ fontWeight: '800', color: colors.ink }}>{`${x.k}k`}</Text>
            </View>
          );
        })}
      </Card>
      <Card style={{ gap: 2 }}>
        <Row label={t('Stock bought through Pesara')} value={formatKsh(r.stock_minor)} />
        <Row label={t('Repaid so far')} value={formatKsh(r.repaid_minor)} />
        <Row label={t('Orders being repaid')} value={String(r.orders_open)} />
        {r.late_now_minor > 0 && <Row label={t('Late right now')} value={formatKsh(r.late_now_minor)} />}
        <Row label={t('Check code')} value={`${r.check_code} · ${formatDate(r.as_of)}`} />
      </Card>
      <Button label={t('Share my record')} icon="logo-whatsapp" onPress={() => Share.share({ message: text })} />
      <Body muted>{t('Share it with a supplier or landlord. They can check the code with Pesara.')}</Body>
      {Platform.OS === 'web' && <Button label={t('Print or save as PDF')} variant="ghost" icon="print-outline" onPress={() => window.print()} />}
      {s && s.given_minor > 0 && (
        <Card>
          <Heading>{t('Sadaqah from Pesara members')}</Heading>
          <Row label={t('Given by members so far')} value={formatKsh(s.given_minor)} strong />
          <Row label={t('This month')} value={formatKsh(s.this_month_minor)} />
          {s.mine_minor > 0 && <Row label={t('Your part')} value={formatKsh(s.mine_minor)} />}
          {s.paid_out_minor > 0 && <Body muted>{t('{amount} already given to {who}.', { amount: formatKsh(s.paid_out_minor), who: s.recipients.join(', ') })}</Body>}
          <Body muted>{t('Round up and the extra goes to Sadaqah.')}</Body>
        </Card>
      )}
    </ScrollScreen>
  );
}
