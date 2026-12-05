import { TopButton, TopChips, TopFigure, TopSkeleton, TopTitle } from '@/components/top';
import { Ionicons } from '@expo/vector-icons';
import { BRASS } from '@/components/lux';
import { ContractsCard } from '@/components/contract-view';
import { DownloadButton } from '@/components/download-button';
import { downloadStatement } from '@/lib/pdf';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { dateLocale } from '@/lib/lang-state';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FeeCard } from '@/components/fee-card';
import { H, Hero, Money } from '@/components/premium';
import { Timeline, type Step } from '@/components/fx';
import { Body, Button, Card, ErrorText, Heading, ListItem, Loading, Pill, Row, ScrollScreen } from '@/components/ui';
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
  const [signed, setSigned] = useState<boolean | null>(null);
  const [refund, setRefund] = useState<{ deposit_minor: number; fee_minor: number; reference: string | null; created_at: string } | null>(null);

  const load = useCallback(async () => {
    const [{ data: r }, { data: i }, { data: f }, { data: g }, { data: x }, { data: c }] = await Promise.all([
      supabase.from('stock_requests').select('*').eq('id', id).single(),
      supabase.from('stock_instalments').select('*').eq('request_id', id).order('seq'),
      supabase.from('member_fees').select('*').eq('request_id', id).maybeSingle(),
      supabase.from('request_guarantors').select('role, full_name, phone, relationship').eq('request_id', id),
      supabase.from('order_refunds').select('deposit_minor, fee_minor, reference, created_at').eq('request_id', id).maybeSingle(),
      supabase.from('contracts').select('status').eq('request_id', id).eq('kind', 'murabaha').neq('status', 'void'),
    ]);
    const cs = (c as { status: string }[] | null) ?? [];
    setSigned(cs.length ? cs.every((k) => k.status === 'signed') : null);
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

  if (!req || !product) return <ScrollScreen title={t('Financing')} top={<TopSkeleton />}><Loading /></ScrollScreen>;

  const qard = product.structure === 'qard';
  const today = todayIso();
  const outstanding = (req.sale_price_minor ?? 0) - req.paid_minor;
  const nextDue = nextPaymentMinor(inst, today);
  const repaying = req.status === 'supplier_paid' || req.status === 'delivered';
  const closed = ['declined', 'rejected', 'cancelled', 'expired'].includes(req.status);

  const upfrontMinor = upfront ? upfront.amount_minor : req.deposit_minor + (req.processing_fee_minor ?? 0);
  const weekly = req.sale_price_minor != null && req.instalment_count ? Math.ceil(req.sale_price_minor / req.instalment_count / 100) * 100 : null;
  const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' }) : undefined);
  const upPaid = !!upfront && upfront.status !== 'due';
  const raw: { title: string; when?: string; done: boolean }[] = [
    { title: t('Order sent'), when: when(req.created_at), done: true },
    { title: t('Price offered'), when: when(req.offered_at), done: !!req.offered_at },
    { title: t('Accepted and signed'), when: when(req.accepted_at), done: !!req.accepted_at && signed !== false },
    { title: qard ? t('Fee paid') : t('Upfront paid'), done: upPaid || !!req.supplier_paid_at },
    { title: qard ? t('Pesara sent the money') : t('Pesara paid the supplier'), when: when(req.supplier_paid_at), done: !!req.supplier_paid_at },
    { title: qard ? t('Money received') : t('Stock received'), when: when(req.delivered_at), done: !!req.delivered_at || req.status === 'completed' },
    req.status === 'completed'
      ? { title: t('Fully paid'), when: when(req.completed_at), done: true }
      : { title: t('Weekly payments'), when: req.first_due_date ? t('From {date}', { date: when(req.first_due_date) ?? '' }) : undefined, done: false },
  ];
  const firstOpen = raw.findIndex((x) => !x.done);
  const tracker: Step[] = raw.map((x, i) => ({ title: x.title, when: x.when, state: x.done ? 'done' : i === firstOpen ? 'now' : 'later' }));
  // Every state has a green top, so the page never jumps from green (loading) to plain, and the next step is always first.
  const stateTop = closed ? <TopTitle icon="close-circle-outline" title={t(STATUS_LABEL[req.status])} sub={req.ref} />
    : req.status === 'completed' ? <TopTitle icon="checkmark-circle-outline" title={t('Fully paid. Asante!')} sub={t('Paying on time raises how much stock you can order next time.')} />
    : req.status === 'requested' ? <TopTitle icon="time-outline" title={t('We are getting your price')} sub={t('We are checking with the wholesaler. You will get the price by SMS.')} />
    : req.status === 'offered' && req.sale_price_minor != null ? <View style={{ gap: 14 }}>
        <TopFigure label={t('Your fixed price')} value={formatKsh(req.sale_price_minor)}
          note={weekly ? t('{now} now, then {n} weekly payments of about {w}', { now: formatKsh(upfrontMinor), n: req.instalment_count ?? 0, w: formatKsh(weekly) }) : undefined} />
        <TopChips items={[{ icon: 'pricetag-outline', label: t('Price never changes') }, { icon: 'close-circle-outline', label: t('No late charges') }]} />
        <TopButton label={t('Accept offer')} icon="checkmark-circle-outline" onPress={confirmAccept} />
      </View>
    : req.status === 'accepted' ? <View style={{ gap: 14 }}>
        <TopTitle icon="footsteps-outline" title={t('Two steps and we buy your stock')} sub={req.ref} />
        <TopChips items={[
          { icon: signed ? 'checkmark-circle' : 'create-outline', label: signed ? t('Agreement signed') : t('1. Sign the agreement'), done: !!signed },
          { icon: upfront && upfront.status !== 'due' ? 'checkmark-circle' : 'cash-outline',
            label: upfront && upfront.status !== 'due' ? t('Upfront paid') : t('2. Pay {amount}', { amount: formatKsh(upfrontMinor) }), done: !!upfront && upfront.status !== 'due' },
        ]} />
      </View>
    : undefined;

  return (
    <ScrollScreen title={t(product.name)} onRefresh={load}
      top={stateTop ?? (req.sale_price_minor != null ? <View style={{ gap: 14 }}>
          <Text style={{ color: H.soft, fontSize: 14 }}>{`${req.ref} · ${t(STATUS_LABEL[req.status])}`}</Text>
          <View style={{ gap: 4 }}>
            <Text style={{ color: H.soft, fontSize: 15 }}>{t('Left to pay')}</Text>
            <Money minor={outstanding} size={56} />
          </View>
          {inst.length > 1 && (
            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {inst.slice(0, 12).map((i) => {
                  const st = instalmentState(i, today);
                  return <View key={i.id} style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: st === 'paid' ? H.gold : st === 'overdue' ? '#F28B82' : 'rgba(255,255,255,0.18)' }} />;
                })}
              </View>
              <Text style={{ color: H.soft, fontSize: 13.5 }}>
                {t('{n} of {total} weeks paid · {paid} paid of {price}', { n: inst.filter((i) => instalmentState(i, today) === 'paid').length, total: inst.length, paid: formatKsh(req.paid_minor), price: formatKsh(req.sale_price_minor) })}
              </Text>
            </View>
          )}
      </View> : <TopTitle icon="wallet-outline" title={req.ref} sub={t(STATUS_LABEL[req.status])} />)}>
      {<Card>
        <ListItem icon={PRODUCT_ICON[product.code] ?? 'wallet'} tone={qard ? 'yellow' : 'green'} title={req.ref} subtitle={t(STATUS_LABEL[req.status])} />
        {!closed && <View style={{ marginTop: 12 }}><Timeline steps={tracker} /></View>}
        {closed && <Pill label={t(STATUS_LABEL[req.status])} tone="bad" />}
        {req.status === 'rejected' && req.admin_note && <Body>{req.admin_note}</Body>}
        {refund && refund.deposit_minor + refund.fee_minor > 0 && (
          <Body>{t('We sent {amount} back to you on {date}, ref {ref}.', { amount: formatKsh(refund.deposit_minor + refund.fee_minor), date: formatDate(refund.created_at), ref: refund.reference ?? '' })}</Body>
        )}
      </Card>}

      {req.status === 'completed' && (
        <Card style={{ borderWidth: 1, borderColor: BRASS, alignItems: 'center', paddingVertical: 24 }}>
          <Ionicons name="ribbon-outline" size={30} color={colors.brass} />
          <Text style={{ fontFamily: fonts.figure, fontSize: 26, color: colors.ink, textAlign: 'center' }}>{t('Fully paid. Hongera!')}</Text>
          <Body muted>{t('Paid off: {amount}. You can order again.', { amount: formatKsh(req.paid_minor) })}</Body>
        </Card>
      )}

      {req.status === 'offered' && (
        <Card style={{ borderWidth: 2, borderColor: colors.yellow }}>
          <Heading>{t('Your offer')}</Heading>
          <Body muted>
            {qard
              ? t('Interest-free. You pay back exactly what you receive.')
              : t('Bought from {seller} at this fixed price. No interest, no late charges.', { seller: req.supplier_name })}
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
          <Body muted>{t('First payment 7 days after payout, then weekly. No late charges.')}</Body>
          <Row label={t('Offer open until')} value={formatDate(req.offer_expires_at)} />
          {req.admin_note && <Body>{req.admin_note}</Body>}
          <Button label={t('Accept offer')} variant="accent" onPress={confirmAccept} loading={busy === 'accept'} />
          <Button label={t('Decline')} variant="ghost" onPress={() => call('decline', 'respond_to_stock_offer', { p_request: id, p_accept: false })} loading={busy === 'decline'} />
        </Card>
      )}

      {['accepted', 'supplier_paid', 'delivered'].includes(req.status) && <ContractsCard requestId={req.id} />}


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
          <Button label={t('Pay now')} variant="accent" icon="arrow-forward" onPress={() => router.push({ pathname: '/pay-now', params: { id } })} />
        </Card>
      )}

      {inst.length > 0 && (
        <>
          <Heading>{t('Payment plan')}</Heading>
          <Card>
            {inst.map((i, k) => {
              const st = instalmentState(i, today);
              const nextOne = st !== 'paid' && inst.findIndex((x) => instalmentState(x, today) !== 'paid') === k;
              return (
                <View key={i.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: k === inst.length - 1 ? 0 : 1, borderBottomColor: colors.line }}>
                  <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: st === 'paid' ? colors.yellow : st === 'overdue' ? colors.danger : 'transparent',
                    borderWidth: st === 'paid' || st === 'overdue' ? 0 : 2, borderColor: nextOne ? colors.green : colors.line }}>
                    {st === 'paid' && <Ionicons name="checkmark" size={16} color={colors.green} />}
                    {st === 'overdue' && <Ionicons name="alert" size={15} color="#fff" />}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15.5, fontWeight: '600', color: colors.ink }}>{formatDate(i.due_date)}</Text>
                    <Text style={{ fontSize: 13, color: st === 'overdue' ? colors.danger : colors.muted }}>
                      {{ paid: t('Paid'), part: t('{amount} paid', { amount: formatKsh(i.paid_minor) }), overdue: t('Overdue'), due: nextOne ? t('Next') : t('Due') }[st]}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 15.5, fontWeight: '700', color: st === 'paid' ? colors.muted : colors.ink, fontVariant: ['tabular-nums'] }}>{formatKsh(i.amount_minor)}</Text>
                </View>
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
