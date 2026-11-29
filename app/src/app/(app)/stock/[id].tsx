import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Heading, Loading, Pill, Row, ScrollScreen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { formatDate, formatKsh, todayIso } from '@/lib/money';
import { instalmentState, nextPaymentMinor } from '@/lib/schedule';
import { supabase } from '@/lib/supabase';
import { STATUS_LABEL, type Instalment, type StockRequest } from '@/lib/types';
import { colors } from '@/theme';

const FREQ = { daily: 'day', weekly: 'week', monthly: 'month' } as const;

export default function StockDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useAuth();
  const [req, setReq] = useState<StockRequest | null>(null);
  const [inst, setInst] = useState<Instalment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [payMsg, setPayMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [{ data: r }, { data: i }] = await Promise.all([
      supabase.from('stock_requests').select('*').eq('id', id).single(),
      supabase.from('stock_instalments').select('*').eq('request_id', id).order('seq'),
    ]);
    setReq(r as StockRequest);
    setInst((i as Instalment[]) ?? []);
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function call(name: string, fn: string, args: Record<string, unknown>) {
    setError(null);
    setBusy(name);
    const { error: e } = await supabase.rpc(fn, args);
    setBusy(null);
    if (e) setError(friendlyError(e));
    await load();
  }

  function confirmAccept() {
    if (!req) return;
    Alert.alert(
      'Accept this offer?',
      `You agree to pay ${formatKsh(req.sale_price_minor)} in ${req.instalment_count} instalments. The price will not change.`,
      [{ text: 'Not yet', style: 'cancel' }, { text: 'Accept', onPress: () => call('accept', 'respond_to_stock_offer', { p_request: id, p_accept: true }) }],
    );
  }

  async function pay(amountMinor: number) {
    setError(null);
    setPayMsg(null);
    setBusy('pay');
    const { data, error: e } = await supabase.functions.invoke('mpesa-stk', {
      body: { stock_request_id: id, amount_minor: amountMinor, phone: profile?.phone },
    });
    if (e || !data?.id) {
      setBusy(null);
      return setError('We could not start the M-Pesa payment. Please try again.');
    }
    setPayMsg('Check your phone and enter your M-Pesa PIN.');
    // Wait up to 90 seconds for Safaricom to confirm.
    for (let n = 0; n < 30; n++) {
      await new Promise((r) => setTimeout(r, 3000));
      const { data: m } = await supabase.from('mpesa_requests').select('status, result_desc').eq('id', data.id).single();
      if (m?.status === 'success') { setPayMsg('Payment received. Asante!'); break; }
      if (m?.status === 'failed') { setPayMsg(null); setError(m.result_desc ?? 'The payment did not go through.'); break; }
    }
    setBusy(null);
    await load();
  }

  if (!req) return <ScrollScreen title="Stock order"><Loading /></ScrollScreen>;

  const today = todayIso();
  const outstanding = (req.sale_price_minor ?? 0) - req.paid_minor;
  const nextDue = nextPaymentMinor(inst, today);
  const canPay = req.status === 'supplier_paid' || req.status === 'delivered';

  return (
    <ScrollScreen title={`Order ${req.ref}`}>
      <Pill label={STATUS_LABEL[req.status]} tone={req.status === 'offered' ? 'warn' : req.status === 'completed' ? 'good' : 'neutral'} />

      {req.status === 'offered' && (
        <Card>
          <Heading>Your offer</Heading>
          <Body muted>Pesara buys this stock from {req.supplier_name} and sells it to you at this price. No interest, and no penalties if you pay late.</Body>
          <Row label="Stock cost" value={formatKsh(req.cost_minor)} />
          <Row label="Pesara profit (fixed)" value={formatKsh(req.markup_minor)} />
          <Row label="You pay in total" value={formatKsh(req.sale_price_minor)} strong />
          <Row label="Instalments" value={`${req.instalment_count}, one every ${FREQ[req.frequency!]}`} />
          <Row label="First payment" value={formatDate(req.first_due_date)} />
          <Row label="Offer open until" value={formatDate(req.offer_expires_at)} />
          {req.admin_note && <Body>{req.admin_note}</Body>}
          <Button label="Accept offer" onPress={confirmAccept} loading={busy === 'accept'} />
          <Button label="Decline" variant="ghost" onPress={() => call('decline', 'respond_to_stock_offer', { p_request: id, p_accept: false })} loading={busy === 'decline'} />
        </Card>
      )}

      {req.status === 'rejected' && req.admin_note && <Card><Body>{req.admin_note}</Body></Card>}

      {req.sale_price_minor != null && req.status !== 'offered' && (
        <Card>
          <Row label="Total price" value={formatKsh(req.sale_price_minor)} />
          <Row label="Paid" value={formatKsh(req.paid_minor)} />
          <Row label="Left to pay" value={formatKsh(outstanding)} strong />
        </Card>
      )}

      {req.status === 'supplier_paid' && (
        <Card>
          <Body>We have paid {req.supplier_name}. Tap below once the stock reaches your duka.</Body>
          <Button label="I have received the stock" onPress={() => call('deliver', 'confirm_stock_delivered', { p_request: id })} loading={busy === 'deliver'} />
        </Card>
      )}

      {canPay && outstanding > 0 && (
        <Card>
          <Heading>Pay with M-Pesa</Heading>
          <Body muted>We will send a payment request to {profile?.phone ? `0${profile.phone.slice(3)}` : 'your phone'}.</Body>
          {payMsg && <Text style={{ color: colors.green, fontWeight: '700' }}>{payMsg}</Text>}
          <Button label={`Pay ${formatKsh(nextDue)} now`} onPress={() => pay(nextDue)} loading={busy === 'pay'} disabled={busy === 'pay'} />
          {nextDue < outstanding && (
            <Button label={`Pay everything (${formatKsh(outstanding)})`} variant="ghost" onPress={() => pay(outstanding)} disabled={busy === 'pay'} />
          )}
        </Card>
      )}

      {inst.length > 0 && (
        <>
          <Heading>Payment plan</Heading>
          <Card>
            {inst.map((i) => {
              const s = instalmentState(i, today);
              return (
                <View key={i.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 }}>
                  <Text style={{ color: colors.ink }}>{formatDate(i.due_date)}</Text>
                  <Text style={{ color: colors.ink, fontWeight: '600' }}>{formatKsh(i.amount_minor)}</Text>
                  <Pill
                    label={{ paid: 'Paid', part: 'Part paid', overdue: 'Overdue', due: 'Due' }[s]}
                    tone={{ paid: 'good', part: 'warn', overdue: 'bad', due: 'neutral' }[s] as 'good'}
                  />
                </View>
              );
            })}
          </Card>
        </>
      )}

      <Heading>What you asked for</Heading>
      <Card>
        <Row label="Supplier" value={req.supplier_name} />
        <Row label="Paid to" value={req.supplier_payment} />
        {req.items.map((it, n) => (
          <Row key={n} label={`${it.qty} × ${it.name}`} value={formatKsh(it.qty * it.unit_cost_minor)} />
        ))}
        <Row label="Requested total" value={formatKsh(req.requested_total_minor)} strong />
      </Card>

      {req.status === 'requested' && (
        <Button label="Cancel request" variant="ghost" onPress={() => call('cancel', 'cancel_stock_request', { p_request: id })} loading={busy === 'cancel'} />
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </ScrollScreen>
  );
}
