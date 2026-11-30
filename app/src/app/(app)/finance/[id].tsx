import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { FeeCard } from '@/components/fee-card';
import { Body, Button, Card, ErrorText, Heading, ListItem, Loading, Pill, ProgressBar, Row, ScrollScreen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { formatDate, formatKsh, todayIso } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { instalmentState, nextPaymentMinor } from '@/lib/schedule';
import { supabase } from '@/lib/supabase';
import { useMpesaPay } from '@/lib/mpesa';
import { GUARANTOR_LABEL, PRODUCT_ICON, STATUS_LABEL, type FinancingProduct, type Guarantor, type Instalment, type MemberFee, type StockRequest } from '@/lib/types';
import { colors } from '@/theme';


// The steps every request goes through, shown as a simple tracker.
const STEPS = [
  { key: 'requested', label: 'Requested' },
  { key: 'offered', label: 'Offer' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'supplier_paid', label: 'Paid out' },
  { key: 'completed', label: 'Fully paid' },
] as const;
const ORDER = ['requested', 'offered', 'accepted', 'supplier_paid', 'delivered', 'completed'];

export default function FinanceDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useAuth();
  const [req, setReq] = useState<StockRequest | null>(null);
  const [product, setProduct] = useState<FinancingProduct | null>(null);
  const [inst, setInst] = useState<Instalment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [upfront, setUpfront] = useState<MemberFee | null>(null);
  const [guarantors, setGuarantors] = useState<Guarantor[]>([]);

  const load = useCallback(async () => {
    const [{ data: r }, { data: i }, { data: f }, { data: g }] = await Promise.all([
      supabase.from('stock_requests').select('*').eq('id', id).single(),
      supabase.from('stock_instalments').select('*').eq('request_id', id).order('seq'),
      supabase.from('member_fees').select('*').eq('request_id', id).maybeSingle(),
      supabase.from('request_guarantors').select('role, full_name, phone, relationship').eq('request_id', id),
    ]);
    const request = r as StockRequest;
    setReq(request);
    setInst((i as Instalment[]) ?? []);
    setUpfront(f as MemberFee | null);
    setGuarantors((g as Guarantor[]) ?? []);
    if (request) {
      const { data: p } = await supabase.from('financing_products').select('*').eq('code', request.product_code).single();
      setProduct(p as FinancingProduct);
    }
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
      `You agree to buy at this price: ${formatKsh(req.deposit_minor + (req.processing_fee_minor ?? 0))} now, then ${formatKsh(req.sale_price_minor)} in ${req.instalment_count} weekly payments. The price will not change.`,
      [{ text: 'Not yet', style: 'cancel' }, { text: 'Accept', onPress: () => call('accept', 'respond_to_stock_offer', { p_request: id, p_accept: true }) }],
    );
  }

  const mpesa = useMpesaPay(load);
  const pay = (amountMinor: number) => mpesa.pay({ stock_request_id: id, amount_minor: amountMinor });

  if (!req || !product) return <ScrollScreen title="Financing"><Loading /></ScrollScreen>;

  const qard = product.structure === 'qard';
  const today = todayIso();
  const outstanding = (req.sale_price_minor ?? 0) - req.paid_minor;
  const nextDue = nextPaymentMinor(inst, today);
  const repaying = req.status === 'supplier_paid' || req.status === 'delivered';
  const closed = ['declined', 'rejected', 'cancelled', 'expired'].includes(req.status);
  const stepIndex = ORDER.indexOf(req.status === 'delivered' ? 'supplier_paid' : req.status);

  return (
    <ScrollScreen title={product.name}>
      <Card>
        <ListItem icon={PRODUCT_ICON[product.code] ?? 'wallet'} tone={qard ? 'yellow' : 'green'} title={req.ref} subtitle={STATUS_LABEL[req.status]} />
        {!closed && (
          <View style={styles.steps}>
            {STEPS.map((s, i) => {
              const done = stepIndex >= ORDER.indexOf(s.key);
              return (
                <View key={s.key} style={styles.step}>
                  <View style={[styles.stepDot, done && styles.stepDotOn]} />
                  <Text style={[styles.stepText, done && { color: colors.ink }]}>{s.label}</Text>
                  {i < STEPS.length - 1 && <View style={[styles.stepLine, stepIndex > ORDER.indexOf(s.key) && styles.stepLineOn]} />}
                </View>
              );
            })}
          </View>
        )}
        {closed && <Pill label={STATUS_LABEL[req.status]} tone="bad" />}
        {req.status === 'rejected' && req.admin_note && <Body>{req.admin_note}</Body>}
      </Card>

      {req.status === 'offered' && (
        <Card style={{ borderWidth: 2, borderColor: colors.yellow }}>
          <Heading>Your offer</Heading>
          <Body muted>
            {qard
              ? 'Interest-free. You pay back exactly what you receive.'
              : `Pesara buys this from ${req.supplier_name} and sells it to you at this fixed price. No interest and no late penalties.`}
          </Body>
          {qard ? (
            <>
              <Row label="Amount sent to your M-Pesa" value={formatKsh(req.cost_minor)} />
              <Row label="Interest or profit" value={formatKsh(0)} />
            </>
          ) : (
            <>
              <Row label="Stock from your seller" value={formatKsh(req.cost_minor)} />
              <Row label="Your deposit (15%)" value={formatKsh(req.deposit_minor)} />
              <Row label="Pesara pays the rest" value={formatKsh((req.cost_minor ?? 0) - req.deposit_minor)} />
              <Row label="Pesara profit (fixed)" value={formatKsh(req.markup_minor)} />
            </>
          )}
          <Row label="You pay after payout" value={formatKsh(req.sale_price_minor)} strong />
          <Row label="Weekly payments, Fridays by 6pm" value={`${req.instalment_count} of about ${formatKsh(Math.ceil((req.sale_price_minor ?? 0) / 100 / (req.instalment_count ?? 1)) * 100)}`} />
          <View style={styles.upfront}>
            <Text style={styles.upfrontTitle}>Pay before we {qard ? 'send the money' : 'buy the stock'}</Text>
            {!qard && <Row label="Deposit" value={formatKsh(req.deposit_minor)} />}
            <Row label="Processing fee" value={formatKsh(req.processing_fee_minor)} />
            <Row label="Upfront total" value={formatKsh(req.deposit_minor + (req.processing_fee_minor ?? 0))} strong />
          </View>
          <Body muted>The first payment is the first Friday at least a week after payout. No late penalties.</Body>
          <Row label="Offer open until" value={formatDate(req.offer_expires_at)} />
          {req.admin_note && <Body>{req.admin_note}</Body>}
          <Button label="Accept offer" variant="accent" onPress={confirmAccept} loading={busy === 'accept'} />
          <Button label="Decline" variant="ghost" onPress={() => call('decline', 'respond_to_stock_offer', { p_request: id, p_accept: false })} loading={busy === 'decline'} />
        </Card>
      )}

      {req.sale_price_minor != null && req.status !== 'offered' && !closed && (
        <Card style={{ backgroundColor: colors.green }}>
          <Text style={styles.cardLabel}>Left to pay</Text>
          <Text style={styles.cardAmount}>{formatKsh(outstanding)}</Text>
          <ProgressBar value={req.sale_price_minor ? req.paid_minor / req.sale_price_minor : 0} light />
          <Text style={styles.cardSmall}>{formatKsh(req.paid_minor)} paid of {formatKsh(req.sale_price_minor)}</Text>
        </Card>
      )}

      {req.status === 'accepted' && upfront && (
        <FeeCard
          fee={upfront}
          intro={qard ? 'Pay the processing fee and we will send the money to your M-Pesa.' : `Pay this and we will pay ${req.supplier_name} for your stock.`}
          onPaid={load}
        />
      )}
      {req.status === 'accepted' && upfront && upfront.status !== 'due' && (
        <Card>
          <Body>{qard ? 'We are sending the money to your M-Pesa.' : `We are paying ${req.supplier_name}. You will be asked to confirm delivery.`}</Body>
        </Card>
      )}

      {req.status === 'supplier_paid' && (
        <Card>
          <Body>{qard ? 'Did the money arrive on your M-Pesa?' : `We have paid ${req.supplier_name}. Tap below once it reaches your duka.`}</Body>
          <Button label={qard ? 'Yes, I received it' : 'I have received it'} onPress={() => call('deliver', 'confirm_stock_delivered', { p_request: id })} loading={busy === 'deliver'} icon="checkmark-circle-outline" />
        </Card>
      )}

      {repaying && outstanding > 0 && (
        <Card>
          <Heading>Pay with M-Pesa</Heading>
          <Body muted>We will send a payment request to {profile ? formatKenyanPhone(profile.phone) : 'your phone'}.</Body>
          {mpesa.message && <Text style={{ color: colors.good, fontWeight: '700' }}>{mpesa.message}</Text>}
          {mpesa.error && <ErrorText>{mpesa.error}</ErrorText>}
          <Button label={`Pay ${formatKsh(nextDue)}`} variant="accent" onPress={() => pay(nextDue)} loading={mpesa.busy} disabled={mpesa.busy} icon="phone-portrait-outline" />
          {nextDue < outstanding && (
            <Button label={`Pay everything (${formatKsh(outstanding)})`} variant="ghost" onPress={() => pay(outstanding)} disabled={mpesa.busy} />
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
                <ListItem
                  key={i.id}
                  icon={s === 'paid' ? 'checkmark-circle' : s === 'overdue' ? 'alert-circle-outline' : 'time-outline'}
                  tone={s === 'paid' ? 'green' : s === 'overdue' ? 'red' : 'yellow'}
                  title={formatDate(i.due_date)}
                  subtitle={{ paid: 'Paid', part: `${formatKsh(i.paid_minor)} paid`, overdue: 'Overdue', due: 'Due' }[s]}
                  right={formatKsh(i.amount_minor)}
                />
              );
            })}
          </Card>
        </>
      )}

      <Heading>Details</Heading>
      <Card>
        {!qard && <Row label="Seller" value={req.supplier_name} />}
        <Row label="Paid to" value={qard ? formatKenyanPhone(req.supplier_payment) : req.supplier_payment} />
        {req.items.map((it, n) => (
          <Row key={n} label={qard ? `For: ${it.name}` : `${it.qty} × ${it.name}`} value={formatKsh(it.qty * it.unit_cost_minor)} />
        ))}
        <Row label="Requested" value={formatKsh(req.requested_total_minor)} strong />
      </Card>
      {upfront && req.status !== 'accepted' && <FeeCard fee={upfront} onPaid={load} />}
      {guarantors.length > 0 && (
        <>
          <Heading>{guarantors.length > 1 ? 'Guarantors' : 'Guarantor'}</Heading>
          <Card>
            {guarantors.map((x) => (
              <Row key={x.role} label={GUARANTOR_LABEL[x.role]} value={`${x.full_name} · ${formatKenyanPhone(x.phone)}`} />
            ))}
          </Card>
        </>
      )}

      {req.status === 'requested' && (
        <Button label="Cancel request" variant="ghost" onPress={() => call('cancel', 'cancel_stock_request', { p_request: id })} loading={busy === 'cancel'} />
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </ScrollScreen>
  );
}

const styles = StyleSheet.create({
  steps: { flexDirection: 'row', marginTop: 8 },
  step: { flex: 1, alignItems: 'center', gap: 6 },
  stepDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.line, zIndex: 1 },
  stepDotOn: { backgroundColor: colors.yellow },
  stepLine: { position: 'absolute', top: 6, left: '50%', right: '-50%', height: 2, backgroundColor: colors.line },
  stepLineOn: { backgroundColor: colors.yellow },
  stepText: { fontSize: 11, fontWeight: '700', color: colors.muted, textAlign: 'center' },
  cardLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 14, fontWeight: '600' },
  cardAmount: { color: '#fff', fontSize: 32, fontWeight: '800' },
  cardSmall: { color: 'rgba(255,255,255,0.75)', fontSize: 13 },
  upfront: { backgroundColor: colors.yellowSoft, borderRadius: 12, padding: 12, gap: 2 },
  upfrontTitle: { fontWeight: '800', color: colors.ink, marginBottom: 4 },
});
