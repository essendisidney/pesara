import { useEffect, useState } from 'react';
import { Linking, Platform, Share, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Row, ScrollScreen, Segmented } from '@/components/ui';
import { EXPRESS_PLANS, expressQuote, type ExpressPlan } from '@/lib/express';
import { formatKsh, shillingsToMinor } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

const REGISTRATION = 60000;
const PAY_TO = 'Paybill 522522, Account 1358798931';

// Duka Stock price calculator for officers and members. Same rules as the server.
export default function Calculator() {
  const [amount, setAmount] = useState('15000');
  const [plan, setPlan] = useState<ExpressPlan>('duka_30');
  const [first, setFirst] = useState<'yes' | 'no'>('yes');
  const [fee, setFee] = useState<number | null>(null);
  const cost = shillingsToMinor(amount) ?? 0;
  const valid = cost >= 100000 && cost % 100 === 0;
  const q = valid ? expressQuote(cost, plan) : null;

  useEffect(() => {
    if (!q) return setFee(null);
    let live = true;
    supabase.rpc('processing_fee_quote', { p_amount_minor: q.financed }).then(({ data }) => { if (live) setFee(data == null ? null : Number(data)); });
    return () => { live = false; };
  }, [q?.financed]); // eslint-disable-line react-hooks/exhaustive-deps

  const reg = first === 'yes' ? REGISTRATION : 0;
  const upfront = q && fee != null ? q.deposit + fee + reg : null;

  function message() {
    if (!q || upfront == null || fee == null) return '';
    return [
      `Pesara Duka Stock: ${formatKsh(cost)} of stock`,
      `Pay now: ${formatKsh(upfront)} (deposit ${formatKsh(q.deposit)} + processing fee ${formatKsh(fee)}${reg ? ` + registration ${formatKsh(reg)}` : ''})`,
      `Then ${q.weeks} weekly payments of ${formatKsh(q.weekly[0])} every Friday (total ${formatKsh(q.price)}).`,
      `Fixed price, no extra charge for paying late. Pay to ${PAY_TO}.`,
    ].join('\n');
  }

  async function share() {
    const text = message();
    if (!text) return;
    if (Platform.OS === 'web') {
      await Linking.openURL(`https://wa.me/?text=${encodeURIComponent(text)}`);
    } else {
      await Share.share({ message: text });
    }
  }

  return (
    <ScrollScreen title="Price calculator">
      <Body muted>Work out exactly what a member pays for Duka Stock before placing the order.</Body>
      <Card>
        <Field label="Stock amount, KSh" value={amount} onChangeText={setAmount} keyboardType="number-pad" />
        {!valid && amount.trim() !== '' && <ErrorText>Enter at least KSh 1,000, in whole shillings.</ErrorText>}
        <Segmented<ExpressPlan> label="Pay back over" value={plan} onChange={setPlan}
          options={(Object.keys(EXPRESS_PLANS) as ExpressPlan[]).map((k) => ({ value: k, label: k === 'duka_30' ? '1 month · 4 Fridays' : '2 weeks · 2 Fridays' }))} />
        <Segmented label="First order? (registration not yet paid)" value={first} onChange={setFirst}
          options={[{ value: 'yes', label: 'Yes, add KSh 600' }, { value: 'no', label: 'No, already registered' }]} />
      </Card>

      {q && (
        <>
          <Heading>Pay now</Heading>
          <Card>
            <Row label="Deposit (15%)" value={formatKsh(q.deposit)} />
            <Row label="Processing fee" value={fee == null ? '…' : formatKsh(fee)} />
            {reg > 0 && <Row label="Registration (first order only)" value={formatKsh(reg)} />}
            <View style={{ height: 1, backgroundColor: colors.line, marginVertical: 4 }} />
            <Row label="Total to pay now" value={upfront == null ? '…' : formatKsh(upfront)} strong />
          </Card>
          <Heading>Then every Friday</Heading>
          <Card>
            <Row label="Pesara pays the wholesaler" value={formatKsh(cost)} />
            <Row label="Pesara finances" value={formatKsh(q.financed)} />
            <Row label={`Markup (${EXPRESS_PLANS[plan].markupBps / 100}%)`} value={formatKsh(q.markup)} />
            <Row label="Fixed price to pay back" value={formatKsh(q.price)} strong />
            <Row label={`${q.weeks} weekly payments`} value={q.weekly.every((w) => w === q.weekly[0]) ? formatKsh(q.weekly[0]) : q.weekly.map((w) => formatKsh(w)).join(', ')} strong />
          </Card>
          <Body muted>{`No extra charge for paying late. Pay to ${PAY_TO}.`}</Body>
          <Button label="Send to the member on WhatsApp" icon="logo-whatsapp" onPress={share} disabled={upfront == null} />
        </>
      )}
    </ScrollScreen>
  );
}
