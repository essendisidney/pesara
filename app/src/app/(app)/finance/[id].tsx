import { Ionicons } from '@expo/vector-icons';
import { BRASS } from '@/components/lux';
import { ContractsCard } from '@/components/contract-view';
import { DownloadButton } from '@/components/download-button';
import { downloadStatement } from '@/lib/pdf';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FeeCard } from '@/components/fee-card';
import { PayToBank } from '@/components/pay-to-bank';
import { Body, Button, Card, ErrorText, Heading, ListItem, Loading, Pill, ProgressBar, Row, ScrollScreen } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { formatDate, formatKsh, todayIso } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { instalmentState, nextPaymentMinor } from '@/lib/schedule';
import { supabase } from '@/lib/supabase';
import { GUARANTOR_LABEL, PRODUCT_ICON, STATUS_LABEL, type FinancingProduct, type Guarantor, type Instalment, type MemberFee, type StockRequest } from '@/lib/types';
import { colors, fonts } from '@/theme';
import { useT } from '@/lib/i18n';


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
  const t = useT();
  const [req, setReq] = useState<StockRequest | null>(null);
  const [product, setProduct] = useState<FinancingProduct | null>(null);
  const [inst, setInst] = useState<Instalment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [upfront, setUpfront] = useState<MemberFee | null>(null);
  const [guarantors, setGuarantors] = useState<Guarantor[]>([]);
  const [refund, setRefund] = useState<{ deposit_minor: number; fee_minor: number; reference: string | null; created_at: string } | null>(null);

  const load = useCallback(async () => {
    const [{ data: r }, { data: i }, { data: f }, { data: g }, { data: x }] = await Promise.all([
      supabase.from('stock_requests').select('*').eq('id', id).single(),
      supabase.from('stock_instalments').select('*').eq('request_id', id).order('seq'),
      supabase.from('member_fees').select('*').eq('request_id', id).maybeSingle(),
      supabase.from('request_guarantors').select('role, full_name, phone, relationship').eq('request_id', id),
      supabase.from('order_refunds').select('deposit_minor, fee_minor, reference, created_at').eq('request_id', id).maybeSingle(),
    ]);
    setRefund(x as typeof refund);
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
    confirmAction(
      t('Accept this offer?'),
      t('You agree to buy at this price: {now} now, then {price} in {n} weekly payments. The price will not change.', { now: formatKsh(req.deposit_minor + (req.processing_fee_minor ?? 0)), price: formatKsh(req.sale_price_minor), n: req.instalment_count ?? 0 }),
      t('Accept'), () => call('accept', 'respond_to_stock_offer', { p_request: id, p_accept: true }), t('Not yet'),
    );
  }

  if (!req || !product) return <ScrollScreen title={t('Financing')}><Loading /></ScrollScreen>;

  const qard = product.structure === 'qard';
  const today = todayIso();
  const outstanding = (req.sale_price_minor ?? 0) - req.paid_minor;
  const nextDue = nextPaymentMinor(inst, today);
  const repaying = req.status === 'supplier_paid' || req.status === 'delivered';
  const closed = ['declined', 'rejected', 'cancelled', 'expired'].includes(req.status);
  const stepIndex = ORDER.indexOf(req.status === 'delivered' ? 'supplier_paid' : req.status);

  return (
    <ScrollScreen title={t(product.name)} onRefresh={load}>
      <Card>
        <ListItem icon={PRODUCT_ICON[product.code] ?? 'wallet'} tone={qard ? 'yellow' : 'green'} title={req.ref} subtitle={t(STATUS_LABEL[req.status])} />
        {!closed && (
          <View style={styles.steps}>
            {STEPS.map((s, i) => {
              const done = stepIndex >= ORDER.indexOf(s.key);
              return (
                <View key={s.key} style={styles.step}>
                  <View style={[styles.stepDot, done && styles.stepDotOn]} />
                  <Text style={[styles.stepText, done && { color: colors.ink }]}>{t(s.label)}</Text>
                  {i < STEPS.length - 1 && <View style={[styles.stepLine, stepIndex > ORDER.indexOf(s.key) && styles.stepLineOn]} />}
                </View>
              );
            })}
          </View>
        )}
        {closed && <Pill label={t(STATUS_LABEL[req.status])} tone="bad" />}
        {req.status === 'rejected' && req.admin_note && <Body>{req.admin_note}</Body>}
        {refund && refund.deposit_minor + refund.fee_minor > 0 && (
          <Body>{t('We sent {amount} back to you on {date}, ref {ref}.', { amount: formatKsh(refund.deposit_minor + refund.fee_minor), date: formatDate(refund.created_at), ref: refund.reference ?? '' })}</Body>
        )}
        {req.status === 'requested' && <Body muted>{t('Pesara is checking your request with the wholesaler. You will get an SMS with the price, usually within a working day.')}</Body>}
      </Card>

      {req.status === 'completed' && (
        <Card style={{ borderWidth: 1, borderColor: BRASS, alignItems: 'center', paddingVertical: 24 }}>
          <Ionicons name="ribbon-outline" size={30} color={colors.brass} />
          <Text style={{ fontFamily: fonts.figure, fontSize: 26, color: colors.ink, textAlign: 'center' }}>{t('Fully paid. Hongera!')}</Text>
          <Body muted>{t('You paid {amount} for this order. It now counts on your Pesara record, and you can order again.', { amount: formatKsh(req.paid_minor) })}</Body>
        </Card>
      )}

      {req.status === 'offered' && (
        <Card style={{ borderWidth: 2, borderColor: colors.yellow }}>
          <Heading>{t('Your offer')}</Heading>
          <Body muted>
            {qard
              ? t('Interest-free. You pay back exactly what you receive.')
              : t('Pesara buys this from {seller} and sells it to you at this fixed price. No interest and no late penalties.', { seller: req.supplier_name })}
          </Body>
          {qard ? (
            <>
              <Row label={t('Amount sent to your M-Pesa')} value={formatKsh(req.cost_minor)} />
              <Row label={t('Interest or profit')} value={formatKsh(0)} />
            </>
          ) : (
            <>
              <Row label={t('Stock from your seller')} value={formatKsh(req.cost_minor)} />
              <Row label={t('Your deposit (15%)')} value={formatKsh(req.deposit_minor)} />
              <Row label={t('Pesara pays the rest')} value={formatKsh((req.cost_minor ?? 0) - req.deposit_minor)} />
              <Row label={t('Pesara profit (fixed)')} value={formatKsh(req.markup_minor)} />
            </>
          )}
          <Row label={t('You pay after payout')} value={formatKsh(req.sale_price_minor)} strong />
          <Row label={t('Weekly payments, every 7 days')} value={t('{n} of about {amount}', { n: req.instalment_count ?? 0, amount: formatKsh(Math.ceil((req.sale_price_minor ?? 0) / 100 / (req.instalment_count ?? 1)) * 100) })} />
          <View style={styles.upfront}>
            <Text style={styles.upfrontTitle}>{qard ? t('Pay before we send the money') : t('Pay before we buy the stock')}</Text>
            {!qard && <Row label={t('Deposit')} value={formatKsh(req.deposit_minor)} />}
            <Row label={t('Processing fee')} value={formatKsh(req.processing_fee_minor)} />
            <Row label={t('Upfront total')} value={formatKsh(req.deposit_minor + (req.processing_fee_minor ?? 0))} strong />
          </View>
          <Body muted>{t('The first payment is 7 days after Pesara pays for your stock, then every 7 days. No late penalties.')}</Body>
          <Row label={t('Offer open until')} value={formatDate(req.offer_expires_at)} />
          {req.admin_note && <Body>{req.admin_note}</Body>}
          <Button label={t('Accept offer')} variant="accent" onPress={confirmAccept} loading={busy === 'accept'} />
          <Button label={t('Decline')} variant="ghost" onPress={() => call('decline', 'respond_to_stock_offer', { p_request: id, p_accept: false })} loading={busy === 'decline'} />
        </Card>
      )}

      {['accepted', 'supplier_paid', 'delivered'].includes(req.status) && <ContractsCard requestId={req.id} />}

      {req.sale_price_minor != null && req.status !== 'offered' && !closed && (
        <Card style={{ backgroundColor: colors.green }}>
          <Text style={styles.cardLabel}>{t('Left to pay')}</Text>
          <Text style={styles.cardAmount}>{formatKsh(outstanding)}</Text>
          <ProgressBar value={req.sale_price_minor ? req.paid_minor / req.sale_price_minor : 0} light />
          <Text style={styles.cardSmall}>{t('{paid} paid of {total}', { paid: formatKsh(req.paid_minor), total: formatKsh(req.sale_price_minor) })}</Text>
        </Card>
      )}

      {req.status === 'accepted' && upfront && (
        <FeeCard
          fee={upfront}
          intro={qard ? t('Pay the processing fee and we will send the money to your M-Pesa.') : t('Pay this and we will pay {seller} for your stock.', { seller: req.supplier_name })}
          onPaid={load}
        />
      )}
      {req.status === 'accepted' && upfront && upfront.status !== 'due' && (
        <Card>
          <Body>{qard ? t('We are sending the money to your M-Pesa.') : t('We are paying {seller}. You will be asked to confirm delivery.', { seller: req.supplier_name })}</Body>
        </Card>
      )}

      {req.status === 'supplier_paid' && (
        <Card>
          <Body>{qard ? t('Did the money arrive on your M-Pesa?') : t('We have paid {seller}. Tap below once it reaches your duka.', { seller: req.supplier_name })}</Body>
          <Button label={qard ? t('Yes, I received it') : t('I have received it')} onPress={() => call('deliver', 'confirm_stock_delivered', { p_request: id })} loading={busy === 'deliver'} icon="checkmark-circle-outline" />
        </Card>
      )}

      {repaying && outstanding > 0 && (
        <Card>
          <Heading>{t('Make a payment')}</Heading>
          <Body muted>{t('Next payment {next}. You can pay more, up to {max}.', { next: formatKsh(nextDue), max: formatKsh(outstanding) })}</Body>
          <PayToBank target={{ request_id: id }} amountMinor={nextDue} onSubmitted={load} />
        </Card>
      )}

      {inst.length > 0 && (
        <>
          <Heading>{t('Payment plan')}</Heading>
          <Card>
            {inst.map((i) => {
              const s = instalmentState(i, today);
              return (
                <ListItem
                  key={i.id}
                  icon={s === 'paid' ? 'checkmark-circle' : s === 'overdue' ? 'alert-circle-outline' : 'time-outline'}
                  tone={s === 'paid' ? 'green' : s === 'overdue' ? 'red' : 'yellow'}
                  title={formatDate(i.due_date)}
                  subtitle={{ paid: t('Paid'), part: t('{amount} paid', { amount: formatKsh(i.paid_minor) }), overdue: t('Overdue'), due: t('Due') }[s]}
                  right={formatKsh(i.amount_minor)}
                />
              );
            })}
          </Card>
        </>
      )}

      {['supplier_paid', 'delivered', 'completed', 'written_off'].includes(req.status) && (
        <DownloadButton label={t('Download statement (PDF)')} run={() => downloadStatement(req.id)} />
      )}

      <Heading>{t('Details')}</Heading>
      <Card>
        {!qard && <Row label={t('Seller')} value={req.supplier_name} />}
        <Row label={t('Paid to')} value={qard ? formatKenyanPhone(req.supplier_payment) : req.supplier_payment} />
        {req.items.map((it, n) => (
          <Row key={n} label={qard ? t('For: {item}', { item: it.name }) : `${it.qty} × ${it.name}`} value={formatKsh(it.qty * it.unit_cost_minor)} />
        ))}
        <Row label={t('Requested')} value={formatKsh(req.requested_total_minor)} strong />
      </Card>
      {upfront && req.status !== 'accepted' && <FeeCard fee={upfront} onPaid={load} />}
      {guarantors.length > 0 && (
        <>
          <Heading>{guarantors.length > 1 ? t('Guarantors') : t('Guarantor')}</Heading>
          <Card>
            {guarantors.map((x) => (
              <Row key={x.role} label={t(GUARANTOR_LABEL[x.role])} value={`${x.full_name} · ${formatKenyanPhone(x.phone)}`} />
            ))}
          </Card>
        </>
      )}

      {req.status === 'requested' && (
        <Button label={t('Cancel request')} variant="ghost" onPress={() => call('cancel', 'cancel_stock_request', { p_request: id })} loading={busy === 'cancel'} />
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
  cardAmount: { color: '#fff', fontSize: 40, fontFamily: fonts.figure, letterSpacing: -0.4, fontVariant: ['lining-nums', 'tabular-nums'] },
  cardSmall: { color: 'rgba(255,255,255,0.75)', fontSize: 13 },
  upfront: { backgroundColor: colors.yellowSoft, borderRadius: 12, padding: 12, gap: 2 },
  upfrontTitle: { fontWeight: '800', color: colors.ink, marginBottom: 4 },
});
