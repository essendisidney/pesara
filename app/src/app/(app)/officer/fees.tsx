import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Body, Card, Heading, Loading, Pill, Row, ScrollScreen } from '@/components/ui';
import { GROUP_BOOK_MINOR, MAINTENANCE_MINOR, PASSBOOK_MINOR, REGISTRATION_MINOR } from '@/lib/joining-fees';
import { formatKsh } from '@/lib/money';
import { offerNumbers } from '@/lib/offer';
import { supabase } from '@/lib/supabase';

type Band = { min_minor: number; max_minor: number; fee_minor: number };
type Plan = {
  code: string; name: string; weeks: number; markup_bps: number; deposit_bps: number;
  product: { name: string; flat_fee_minor: number | null } | null;
};

const EXAMPLE_STOCK = 2000000; // KSh 20,000 of stock

const pct = (bps: number) => `${bps / 100}%`;

function bandLabel(b: Band) {
  if (b.min_minor <= 100) return `Up to ${formatKsh(b.max_minor)}`;
  if (b.max_minor >= 100000000) return `${formatKsh(b.min_minor)} and above`;
  return `${formatKsh(b.min_minor)} – ${formatKsh(b.max_minor)}`;
}

function feeFor(bands: Band[], amount: number) {
  return bands.find((b) => amount >= b.min_minor && amount <= b.max_minor)?.fee_minor ?? null;
}

export default function FeeGuide() {
  const [bands, setBands] = useState<Band[] | null>(null);
  const [plans, setPlans] = useState<Plan[] | null>(null);

  useEffect(() => {
    supabase.from('fee_bands').select('min_minor, max_minor, fee_minor').order('min_minor')
      .then(({ data }) => setBands((data as Band[]) ?? []));
    supabase.from('financing_plans')
      .select('code, name, weeks, markup_bps, deposit_bps, product:financing_products(name, flat_fee_minor)')
      .eq('active', true).order('sort')
      .then(({ data }) => setPlans((data as unknown as Plan[]) ?? []));
  }, []);

  const murabaha = plans?.filter((p) => p.markup_bps > 0) ?? [];
  const qard = plans?.filter((p) => p.markup_bps === 0) ?? [];
  const example = murabaha[0];
  const ex = example ? offerNumbers(EXAMPLE_STOCK, example) : null;
  const exFee = ex && bands ? feeFor(bands, ex.financed) : null;

  return (
    <ScrollScreen title="Fee guide">
      <Body muted>What each member pays and how to explain it. These amounts come from the same place the app charges from.</Body>

      <Heading>1. Joining</Heading>
      <Card>
        <Row label="Registration (every member, once)" value={formatKsh(REGISTRATION_MINOR)} strong />
        <Row label="Passbook (only if they want one)" value={formatKsh(PASSBOOK_MINOR)} />
        <Row label="Group Book (chamas only)" value={formatKsh(GROUP_BOOK_MINOR)} />
        <Row label="Maintenance, every month (each chama member too)" value={formatKsh(MAINTENANCE_MINOR)} />
        <Body muted>Registration, Passbook and Group Book are paid once when they join and are not refundable. Maintenance is KSh 200 every month from the month they joined. Unpaid months add up, with no penalty. Staff do not pay it. Savings are separate and stay the member's.</Body>
      </Card>

      <Heading>2. Duka Stock (Murabaha)</Heading>
      <Card>
        <Body>Pesara buys the stock from the wholesaler and sells it to the member at a fixed price, paid weekly. The price is set on day one and never goes up, even if they pay late. There are no penalties.</Body>
        {!plans ? <Loading /> : murabaha.map((p) => (
          <Row key={p.code} label={`${p.weeks * 7} days · ${p.weeks} weekly payments`} value={`${pct(p.markup_bps)} markup`} />
        ))}
        {example && <Body muted>{`The member pays a ${pct(example.deposit_bps)} deposit first. The markup is on the amount Pesara pays after the deposit.`}</Body>}
      </Card>

      <Heading>3. Processing fee</Heading>
      <Card>
        <Body>Pays for the work: CRB check, paperwork, your visit and the system. It is paid upfront with the deposit, before Pesara pays the wholesaler. It is never taken out of the stock.</Body>
        {!bands ? <Loading /> : bands.map((b) => (
          <Row key={b.min_minor} label={bandLabel(b)} value={formatKsh(b.fee_minor)} />
        ))}
        <Body muted>Based on the amount Pesara pays (stock value minus deposit).</Body>
      </Card>

      {qard.length > 0 && (
        <>
          <Heading>4. Qard Hassan</Heading>
          <Card>
            {qard.map((p) => (
              <View key={p.code}>
                <Row label={`${p.weeks} weekly payments`} value="No markup" />
                {p.product?.flat_fee_minor ? <Row label="One flat fee, any amount" value={formatKsh(p.product.flat_fee_minor)} /> : null}
              </View>
            ))}
            <Body muted>Only for members who have saved for 3 months. Up to 5 times their savings.</Body>
          </Card>
        </>
      )}

      {example && ex && (
        <>
          <Heading>{`Example: ${formatKsh(EXAMPLE_STOCK)} of stock, ${example.weeks * 7} days`}</Heading>
          <Card>
            <Row label="Stock value" value={formatKsh(ex.cost)} />
            <Row label={`Deposit (${pct(example.deposit_bps)})`} value={formatKsh(ex.deposit)} />
            <Row label="Pesara pays the rest" value={formatKsh(ex.financed)} />
            <Row label={`Markup (${pct(example.markup_bps)})`} value={formatKsh(ex.markup)} />
            {exFee != null && <Row label="Processing fee" value={formatKsh(exFee)} />}
            {exFee != null && <Row label="Pay today (deposit + processing fee)" value={formatKsh(ex.deposit + exFee)} strong />}
            <Row label="Then pay back" value={formatKsh(ex.owed)} strong />
            <Row label={`${example.weeks} weekly payments of about`} value={formatKsh(ex.weekly)} />
          </Card>
        </>
      )}

      <Heading>Duka Stock Express</Heading>
      <Card>
        <Body>Members with savings and no overdue payments can order on the spot. First order up to 5 times their savings, at most KSh 15,000. After one order is paid off, up to KSh 30,000. After three, up to KSh 50,000.</Body>
        <Body muted>A member cannot start a new order while a weekly payment is overdue, or if maintenance is unpaid after the 5th of the month. Nothing extra is charged. They clear it and order again.</Body>
        <Body muted>The deposit is the member's first payment for the stock, so it is not returned. Her savings are different: they stay hers. While an order is open, savings equal to the order ÷ 5 are held as security (KSh 3,000 for KSh 15,000). When she finishes she chooses: withdraw them, keep saving for a bigger next order, or use them to pay the next order's deposit and fee. If payments are 3 weeks late, finance can use her savings to pay what is owed, never more.</Body>
        <Row label="Pay to" value="Paybill 522522, Account 1358798931" strong />
      </Card>

      <Heading>How to talk about it</Heading>
      <Card>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Pill label="Say: buy and sell" tone="good" />
          <Pill label="Say: fixed price" tone="good" />
          <Pill label="Say: stock for your duka" tone="good" />
        </View>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          <Pill label="Never: loan" tone="bad" />
          <Pill label="Never: borrow" tone="bad" />
          <Pill label="Never: interest" tone="bad" />
        </View>
        <Body muted>Pesara does not lend money. It buys goods and sells them on a fixed price. All money goes to the Pesara KCB account, never to your own number.</Body>
      </Card>
    </ScrollScreen>
  );
}
