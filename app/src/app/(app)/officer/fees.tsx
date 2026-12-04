import { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Text, View } from 'react-native';
import { colors } from '@/theme';
import { expressQuote, processingFee } from '@/lib/express';

import { Body, Card, Heading, Loading, Pill, Row, ScrollScreen } from '@/components/ui';
import { GROUP_BOOK_MINOR, MAINTENANCE_MINOR, PASSBOOK_MINOR, REGISTRATION_MINOR } from '@/lib/joining-fees';
import { formatKsh } from '@/lib/money';
import { offerNumbers } from '@/lib/offer';
import { tr, useT } from '@/lib/i18n';
import { usePayTo } from '@/lib/pay-to';
import { supabase } from '@/lib/supabase';

type Band = { min_minor: number; max_minor: number; fee_minor: number };
type Plan = {
  code: string; product_code: string; name: string; weeks: number; markup_bps: number; deposit_bps: number;
  product: { name: string; flat_fee_minor: number | null; max_minor: number } | null;
};

const EXAMPLE_STOCK = 2000000; // KSh 20,000 of stock

const pct = (bps: number) => `${bps / 100}%`;

function bandLabel(b: Band) {
  if (b.min_minor <= 100) return tr('Up to {amount}', { amount: formatKsh(b.max_minor) });
  if (b.max_minor >= 100000000) return tr('{amount} and above', { amount: formatKsh(b.min_minor) });
  return `${formatKsh(b.min_minor)} – ${formatKsh(b.max_minor)}`;
}

function feeFor(bands: Band[], amount: number) {
  return bands.find((b) => amount >= b.min_minor && amount <= b.max_minor)?.fee_minor ?? null;
}

export default function FeeGuide() {
  const t = useT();
  const pay = usePayTo();
  const [bands, setBands] = useState<Band[] | null>(null);
  const [plans, setPlans] = useState<Plan[] | null>(null);

  useEffect(() => {
    supabase.from('fee_bands').select('min_minor, max_minor, fee_minor').order('min_minor')
      .then(({ data }) => setBands((data as Band[]) ?? []));
    supabase.from('financing_plans')
      .select('code, product_code, name, weeks, markup_bps, deposit_bps, product:financing_products(name, flat_fee_minor, max_minor)')
      .eq('active', true).order('sort')
      .then(({ data }) => setPlans((data as unknown as Plan[]) ?? []));
  }, []);

  const murabaha = plans?.filter((p) => p.markup_bps > 0 && p.product_code === 'duka_stock') ?? [];
  const assetPlans = plans?.filter((p) => p.product_code === 'asset') ?? [];
  const school = plans?.find((p) => p.product_code === 'school_fees');
  const boda = plans?.find((p) => p.product_code === 'boda');
  const threeMonth = murabaha.find((p) => p.code === 'duka_90');
  const qard = plans?.filter((p) => p.markup_bps === 0) ?? [];
  const example = murabaha[0];
  const ex = example ? offerNumbers(EXAMPLE_STOCK, example) : null;
  const exFee = ex && bands ? feeFor(bands, ex.financed) : null;

  return (
    <ScrollScreen title={t('Fee guide')} top={(() => {
      // A new client's first order (KSh 5,000, 30 days): what they pay on day one, from the same sums the app uses.
      const q = expressQuote(500000, 'duka_30'); const fee = processingFee(q.financed);
      return (
        <View style={{ gap: 10 }}>
          <Text style={{ color: '#C9D6D2', fontSize: 13 }}>{t('A new client pays on day one')}</Text>
          <Text style={{ color: '#fff', fontSize: 40, fontWeight: '800', lineHeight: 44 }}>{formatKsh(q.deposit + fee + REGISTRATION_MINOR)}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {[t('Deposit {amount}', { amount: formatKsh(q.deposit) }), t('Registration {amount}', { amount: formatKsh(REGISTRATION_MINOR) }), t('Fee {amount}', { amount: formatKsh(fee) })].map((x) => (
              <Text key={x} style={{ color: '#fff', fontSize: 12.5, backgroundColor: 'rgba(200,241,105,0.16)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5, overflow: 'hidden' }}>{x}</Text>
            ))}
          </View>
          <Text style={{ color: '#C9D6D2', fontSize: 12.5 }}>{t('For a first order of KSh 5,000 over 30 days, then 4 × {w} a week.', { w: formatKsh(q.weekly[0]) })}</Text>
        </View>
      );
    })()}>
      <Heading>{t('1. Joining')}</Heading>
      {[
        { icon: 'id-card-outline', title: t('Registration'), sub: t('Every member, once'), amount: REGISTRATION_MINOR, when: t('Day one, a must') },
        { icon: 'book-outline', title: t('Passbook'), sub: t('Only if they want one'), amount: PASSBOOK_MINOR, when: t('Optional') },
        { icon: 'people-outline', title: t('Group Book'), sub: t('Chamas only'), amount: GROUP_BOOK_MINOR, when: t('Once') },
        { icon: 'calendar-outline', title: t('Monthly fee'), sub: t('Every member, every month'), amount: MAINTENANCE_MINOR, when: t('Within the month') },
      ].map((f) => (
        <View key={f.title} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 20, padding: 14 }}>
          <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: colors.yellowSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={f.icon as React.ComponentProps<typeof Ionicons>['name']} size={20} color={colors.green} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 15 }}>{f.title}</Text>
            <Text style={{ color: colors.muted, fontSize: 12.5 }}>{f.sub}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 16 }}>{formatKsh(f.amount)}</Text>
            <Text style={{ color: colors.muted, fontSize: 11.5 }}>{f.when}</Text>
          </View>
        </View>
      ))}
      <Body muted>{t('Joining fees are not refundable. Unpaid monthly fees add up, with no penalty. Staff do not pay the monthly fee. No interest, no late charges, nothing added later.')}</Body>

      <Heading>{t('2. Duka Stock (Murabaha)')}</Heading>
      <Card>
        <Body>{t('Pesara buys the stock from the wholesaler and sells it to the member at a fixed price, paid weekly. The price is set on day one and never goes up, even if they pay late. There are no penalties.')}</Body>
        {!plans ? <Loading /> : murabaha.map((p) => (
          <Row key={p.code} label={p.weeks >= 12 ? t('3 months · {n} weekly payments', { n: p.weeks }) : t('{days} days · {n} weekly payments', { days: p.weeks * 7, n: p.weeks })} value={t('{pct} markup', { pct: pct(p.markup_bps) })} />
        ))}
        {example && <Body muted>{t('The member pays a {pct} deposit first. The markup is on the amount Pesara pays after the deposit.', { pct: pct(example.deposit_bps) })}</Body>}
      </Card>

      {threeMonth && (
        <>
          <Heading>{t('3-month Duka Stock')}</Heading>
          <Card>
            <Body>{t('Earned, not chosen. Offer it only when the client has paid off 3 Duka Stock orders with no weekly payment more than 7 days late, has been with Pesara for 3 months, has no other open order, and you have visited the business recently.')}</Body>
            <Row label={t('First 3-month order')} value={t('Up to {amount}', { amount: formatKsh(3000000) })} />
            <Row label={t('After one is paid off')} value={t('Up to {amount}', { amount: formatKsh(6000000) })} />
            <Row label={t('After two')} value={t('Up to {amount}', { amount: formatKsh(10000000) })} />
            <Body>{t('The weekly payment can never be more than the biggest weekly payment she has already paid on time. The app checks this for you and shows the 3-month choice only when she qualifies.')}</Body>
            <Body muted>{t('Best for seasonal bulk stock (Ramadhan, school opening, Christmas) or shelving, a fridge or a solar kit. Not for weekly restocking: she would need new stock before this is paid off.')}</Body>
          </Card>
          <Heading>{t('Example: {amount} of stock, 3 months', { amount: formatKsh(2000000) })}</Heading>
          <Card>
            {(() => { const q = offerNumbers(2000000, threeMonth); return (
              <>
                <Row label={t('Deposit ({pct})', { pct: pct(threeMonth.deposit_bps) })} value={formatKsh(q.deposit)} />
                <Row label={t('Pesara pays the rest')} value={formatKsh(q.financed)} />
                <Row label={t('Markup ({pct})', { pct: pct(threeMonth.markup_bps) })} value={formatKsh(q.markup)} />
                <Row label={t('{n} weekly payments of about', { n: threeMonth.weeks })} value={formatKsh(q.weekly)} strong />
                <Body muted>{t('A client who paid KSh 1,904 a week on an KSh 8,000 order gets two and a half times the stock for a lower weekly payment.')}</Body>
              </>
            ); })()}
          </Card>
        </>
      )}

      {assetPlans.length > 0 && (
        <>
          <Heading>{t('Asset Finance')}</Heading>
          <Card>
            <Body>{t('Pesara buys a fridge, freezer, solar kit, shelves, a boda or tools from the dealer and sells it to the client at a fixed price, paid weekly. Pesara pays the dealer directly.')}</Body>
            {assetPlans.map((p) => (
              <Row key={p.code} label={t('{n} weekly payments', { n: p.weeks })} value={t('{pct} markup', { pct: pct(p.markup_bps) })} />
            ))}
            <Row label={t('Deposit')} value={pct(assetPlans[0].deposit_bps)} />
            <Body>{t('Who qualifies: 2 Duka Stock orders paid off with no weekly payment more than 7 days late, and 2 months with Pesara. She can keep restocking while she pays for the asset.')}</Body>
            <Row label={t('First asset')} value={t('Up to {amount}', { amount: formatKsh(5000000) })} />
            <Row label={t('After one is paid off')} value={t('Up to {amount}', { amount: formatKsh(15000000) })} />
            <Row label={t('After two')} value={t('Up to {amount}', { amount: formatKsh(30000000) })} />
            <Body muted>{t('The weekly payment can be at most one and a half times the biggest weekly payment she has already paid on time. Check the item makes her money: a fridge for cold drinks, a freezer for fish, solar to stay open after dark.')}</Body>
            {(() => { const p = assetPlans[0]; const q = offerNumbers(4500000, p); return (
              <>
                <Heading>{t('Example: {amount} fridge, {n} weeks', { amount: formatKsh(4500000), n: p.weeks })}</Heading>
                <Row label={t('Deposit ({pct})', { pct: pct(p.deposit_bps) })} value={formatKsh(q.deposit)} />
                <Row label={t('Markup ({pct})', { pct: pct(p.markup_bps) })} value={formatKsh(q.markup)} />
                <Row label={t('{n} weekly payments of about', { n: p.weeks })} value={formatKsh(q.weekly)} strong />
              </>
            ); })()}
          </Card>
        </>
      )}

      {boda && (
        <>
          <Heading>{t('Boda Finance')}</Heading>
          <Card>
            <Body>{t('An e-boda or petrol boda as one package: the bike, NTSA registration and plates, a GPS tracker and cover for the full 24 months. Pesara pays the dealer and the rider pays weekly. Riders can pay a little every day; it counts towards the week.')}</Body>
            <Row label={t('{n} weekly payments', { n: boda.weeks })} value={t('{pct} markup', { pct: pct(boda.markup_bps) })} />
            <Row label={t('Deposit')} value={pct(boda.deposit_bps)} />
            <Row label={t('First boda')} value={t('Up to {amount}', { amount: formatKsh(28000000) })} />
            <Body>{t('Who can take it: a rider with a chama guarantor, one boda at a time. Get the dealer quote for the full package before you send the request.')}</Body>
            {(() => { const k = offerNumbers(26385000, boda); const b = offerNumbers(20560000, boda); return (
              <>
                <Row label={t('Kiri e-boda package {amount}', { amount: formatKsh(26385000) })} value={t('{weekly} a week', { weekly: formatKsh(k.weekly) })} strong />
                <Row label={t('Petrol Bajaj package {amount}', { amount: formatKsh(20560000) })} value={t('{weekly} a week', { weekly: formatKsh(b.weekly) })} strong />
                <Body muted>{t('That is about KSh 447 a day for the e-boda and KSh 348 a day for the Bajaj. A petrol boda burns about KSh 600 to 800 a day in fuel. Deposit and fee today: KSh 44,578 and KSh 35,840.')}</Body>
              </>
            ); })()}
          </Card>
        </>
      )}

      {school && (
        <>
          <Heading>{t('School Fees')}</Heading>
          <Card>
            <Body>{t('Pesara pays the school directly and the parent pays back weekly over the term at a fixed price. Ask for the fee structure or invoice, and the school paybill and admission number.')}</Body>
            <Row label={t('{n} weekly payments', { n: school.weeks })} value={t('{pct} markup', { pct: pct(school.markup_bps) })} />
            <Row label={t('Deposit')} value={pct(school.deposit_bps)} />
            <Body>{t('New clients can take it, with a chama guarantor. The amount grows with her record:')}</Body>
            <Row label={t('No order paid off yet')} value={t('Up to {amount}', { amount: formatKsh(1000000) })} />
            <Row label={t('After one order paid off')} value={t('Up to {amount}', { amount: formatKsh(3000000) })} />
            <Row label={t('After two')} value={t('Up to {amount}', { amount: formatKsh(5000000) })} />
            {(() => { const q = offerNumbers(1500000, school); return (
              <Body muted>{t('Example: a {amount} term. Deposit {dep}, then {n} weekly payments of about {weekly}.', { amount: formatKsh(1500000), dep: formatKsh(q.deposit), n: school.weeks, weekly: formatKsh(q.weekly) })}</Body>
            ); })()}
            <Body muted>{t('Busiest in January, May and September, when schools open.')}</Body>
          </Card>
        </>
      )}

      <Heading>{t('3. Processing fee')}</Heading>
      <Card>
        <Body>{t('Pays for the work: CRB check, paperwork, your visit and the system. It is paid upfront with the deposit, before Pesara pays the wholesaler. It is never taken out of the stock.')}</Body>
        {!bands ? <Loading /> : bands.map((b) => (
          <Row key={b.min_minor} label={bandLabel(b)} value={formatKsh(b.fee_minor)} />
        ))}
        <Body muted>{t('Based on the amount Pesara pays (stock value minus deposit).')}</Body>
      </Card>

      {qard.length > 0 && (
        <>
          <Heading>{t('4. Qard Hassan')}</Heading>
          <Card>
            {qard.map((p) => (
              <View key={p.code}>
                <Row label={t('{n} weekly payments', { n: p.weeks })} value={t('No markup')} />
                {p.product?.flat_fee_minor ? <Row label={t('One flat fee, any amount')} value={formatKsh(p.product.flat_fee_minor)} /> : null}
              </View>
            ))}
            <Body muted>{t('Only for members who have saved for 3 months. Up to 5 times their savings, and never more than {max}.', { max: formatKsh(qard[0]?.product?.max_minor ?? 2000000) })}</Body>
          </Card>
        </>
      )}

      {example && ex && (
        <>
          <Heading>{t('Example: {amount} of stock, {days} days', { amount: formatKsh(EXAMPLE_STOCK), days: example.weeks * 7 })}</Heading>
          <Card>
            <Row label={t('Stock value')} value={formatKsh(ex.cost)} />
            <Row label={t('Deposit ({pct})', { pct: pct(example.deposit_bps) })} value={formatKsh(ex.deposit)} />
            <Row label={t('Pesara pays the rest')} value={formatKsh(ex.financed)} />
            <Row label={t('Markup ({pct})', { pct: pct(example.markup_bps) })} value={formatKsh(ex.markup)} />
            {exFee != null && <Row label={t('Processing fee')} value={formatKsh(exFee)} />}
            {exFee != null && <Row label={t('Pay today (deposit + processing fee)')} value={formatKsh(ex.deposit + exFee)} strong />}
            <Row label={t('Then pay back')} value={formatKsh(ex.owed)} strong />
            <Row label={t('{n} weekly payments of about', { n: example.weeks })} value={formatKsh(ex.weekly)} />
          </Card>
        </>
      )}

      <Heading>{t('Duka Stock Express')}</Heading>
      <Card>
        <Body>{t('Members with no overdue payments can order on the spot. The limit is 5 times her chama savings (the treasurer confirms the figure and gets an SMS) or, with no chama, half of one month’s business takings checked on her M-Pesa statement, till or with her wholesaler, plus a personal guarantor. Either way it is capped by her record: KSh 5,000 on a first order, KSh 15,000 after one order paid off, KSh 30,000 after two, KSh 50,000 after four.')}</Body>
        <Body>{t('On her first Express order, if she has not paid the KSh 600 registration, it is added to the upfront payment: deposit + processing fee + KSh 600, in one M-Pesa. Example for KSh 15,000 of stock: 2,250 + 1,000 + 600 = KSh 3,850. Never add it to the weekly payments.')}</Body>
        <Body muted>{t('A member cannot start a new order while a weekly payment is overdue, or if maintenance is unpaid after the 5th of the month. Nothing extra is charged.')}</Body>
        <Body muted>{t('Pesara does not take or hold savings. Never collect savings: members keep them with their chama or a bank. The deposit is her first payment for the stock and is not returned.')}</Body>
        <Row label={t('Pay to')} value={t('Paybill {p}, Account {a}', { p: pay.paybill, a: pay.account })} strong />
      </Card>

      <Heading>{t('How to talk about it')}</Heading>
      <Card>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Pill label={t('Say: buy and sell')} tone="good" />
          <Pill label={t('Say: fixed price')} tone="good" />
          <Pill label={t('Say: stock for your duka')} tone="good" />
        </View>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          <Pill label={t('Never: loan')} tone="bad" />
          <Pill label={t('Never: borrow')} tone="bad" />
          <Pill label={t('Never: interest')} tone="bad" />
        </View>
        <Body muted>{t('Pesara does not lend money. It buys goods and sells them on a fixed price. All money goes to the Pesara KCB account, never to your own number.')}</Body>
      </Card>
    </ScrollScreen>
  );
}
