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
  if (!r) return <ScrollScreen title={t('My Pesara record')}><Loading /></ScrollScreen>;
  const pct = r.payments > 0 ? Math.round((100 * r.on_time) / r.payments) : null;
  const text = [
    t('Pesara record for {name} ({no})', { name: r.name ?? '', no: r.member_no ?? '' }),
    t('Member since {date}', { date: formatDate(r.since) }),
    t('Orders fully repaid: {n}', { n: r.orders_completed }),
    t('Stock bought through Pesara: {amount}', { amount: formatKsh(r.stock_minor) }),
    pct != null ? t('Weekly payments on time: {a} of {b} ({p}%)', { a: r.on_time, b: r.payments, p: pct }) : '',
    t('Check code {code}, made {date}. Pesara staff can confirm it.', { code: r.check_code, date: formatDate(r.as_of) }),
  ].filter(Boolean).join('\n');

  return (
    <ScrollScreen title={t('My Pesara record')}>
      <Card style={{ gap: 10 }}>
        <Text style={{ fontFamily: fonts.display, fontSize: 22, color: colors.ink }}>{r.name}</Text>
        <Body muted>{`${r.member_no ?? ''} · ${t('member since {date}', { date: formatDate(r.since) })}`}</Body>
        <Row label={t('Orders fully repaid')} value={String(r.orders_completed)} strong />
        <Row label={t('Orders being repaid')} value={String(r.orders_open)} />
        <Row label={t('Stock bought through Pesara')} value={formatKsh(r.stock_minor)} />
        <Row label={t('Repaid so far')} value={formatKsh(r.repaid_minor)} />
        {pct != null && <Row label={t('Weekly payments on time')} value={`${r.on_time} / ${r.payments} (${pct}%)`} strong />}
        <Row label={t('On-time streak')} value={t('{n} weeks', { n: r.streak })} />
        {r.late_now_minor > 0 && <Row label={t('Late right now')} value={formatKsh(r.late_now_minor)} />}
        <View style={{ padding: 12, borderRadius: 12, backgroundColor: colors.greenSoft }}>
          <Text style={{ color: colors.ink }}>{t('Check code {code} · {date}', { code: r.check_code, date: formatDate(r.as_of) })}</Text>
        </View>
        <Body muted>{t('Show or send this to a supplier, landlord or lender. They can ask Pesara to confirm the check code.')}</Body>
        <Button label={t('Share my record')} icon="share-outline" onPress={() => Share.share({ message: text })} />
        {Platform.OS === 'web' && <Button label={t('Print or save as PDF')} variant="ghost" icon="print-outline" onPress={() => window.print()} />}
      </Card>
      {s && s.given_minor > 0 && (
        <Card>
          <Heading>{t('Sadaqah from Pesara members')}</Heading>
          <Row label={t('Given by members so far')} value={formatKsh(s.given_minor)} strong />
          <Row label={t('This month')} value={formatKsh(s.this_month_minor)} />
          {s.mine_minor > 0 && <Row label={t('Your part')} value={formatKsh(s.mine_minor)} />}
          {s.paid_out_minor > 0 && <Body muted>{t('{amount} already given to {who}.', { amount: formatKsh(s.paid_out_minor), who: s.recipients.join(', ') })}</Body>}
          <Body muted>{t('Round up when you pay your officer, and the extra goes to Sadaqah.')}</Body>
        </Card>
      )}
    </ScrollScreen>
  );
}
