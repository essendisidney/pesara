import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { DownloadButton } from '@/components/download-button';
import { downloadStatement } from '@/lib/pdf';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { CancelRefundCard } from '@/components/cancel-refund';
import { ContractsCard } from '@/components/contract-view';
import { ReceiptsCard, WriteOffCard } from '@/components/order-extras';
import { OrderNotes } from '@/components/order-notes';
import { Body, Button, Card, ErrorText, Field, Heading, Loading, Pill, Row, ScrollScreen, Segmented, Table } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { formatAmount, formatDate, formatKsh, shillingsToMinor } from '@/lib/money';
import { offerNumbers, savingsLimit } from '@/lib/offer';
import { planFit, type PlanCheck } from '@/lib/express';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import {
  GUARANTOR_LABEL, STATUS_LABEL,
  type Duka, type FinancingPlan, type FinancingProduct, type Guarantor, type Instalment, type MemberFee, type StockRequest,
} from '@/lib/types';
import { colors, fonts } from '@/theme';
import { H } from '@/components/premium';
import { TopChips, TopFigure, TopTitle, TopSkeleton } from '@/components/top';
import { plain } from '@/lib/words';

type Method = 'cash' | 'bank' | 'mpesa';
type Payment = { id: string; amount_minor: number; method: string; reference: string; received_at: string };
type Owner = { full_name: string | null; phone: string };

export default function AdminStock() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [req, setReq] = useState<StockRequest | null>(null);
  const [owner, setOwner] = useState<Owner | null>(null);
  const [product, setProduct] = useState<FinancingProduct | null>(null);
  const [plans, setPlans] = useState<FinancingPlan[]>([]);
  const [duka, setDuka] = useState<Duka | null>(null);
  const [guarantors, setGuarantors] = useState<Guarantor[]>([]);
  const [upfront, setUpfront] = useState<MemberFee | null>(null);
  const [inst, setInst] = useState<Instalment[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Offer form
  const [planCode, setPlanCode] = useState<string | null>(null);
  const [cost, setCost] = useState('');
  const [savings, setSavings] = useState('');
  const [saved3, setSaved3] = useState<'yes' | 'no' | null>(null);
  const [fee, setFee] = useState<number | null>(null);
  const [note, setNote] = useState('');
  // Other actions
  const [reference, setReference] = useState('');
  const [paidFrom, setPaidFrom] = useState<'kcb' | 'staff'>('kcb');
  const [charge, setCharge] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<Method>('cash');

  const prefilled = useRef(false);
  const load = useCallback(async () => {
    const { data: r } = await supabase.from('stock_requests').select('*').eq('id', id).single();
    const request = r as StockRequest;
    setReq(request);
    const [{ data: fp }, { data: pl }, { data: o }, { data: d }, { data: g }, { data: f }, { data: i }, { data: p }] = await Promise.all([
      supabase.from('financing_products').select('*').eq('code', request.product_code).single(),
      supabase.from('financing_plans').select('*').eq('product_code', request.product_code).eq('active', true).order('sort'),
      supabase.from('profiles').select('full_name, phone, role').eq('id', request.member_id).single(),
      supabase.from('dukas').select('*').eq('owner_id', request.member_id).maybeSingle(),
      supabase.from('request_guarantors').select('role, full_name, phone, relationship').eq('request_id', id),
      supabase.from('member_fees').select('*').eq('request_id', id).maybeSingle(),
      supabase.from('stock_instalments').select('*').eq('request_id', id).order('seq'),
      supabase.from('stock_payments').select('*').eq('request_id', id).order('received_at'),
    ]);
    const staff = ['admin', 'operations', 'officer'].includes((o as { role?: string } | null)?.role ?? '');
    const planList = ((pl as FinancingPlan[]) ?? []).filter((x) => staff ? true : !x.staff_only);
    setProduct(fp as FinancingProduct);
    setPlans(planList);
    setOwner(o as Owner);
    setDuka(d as Duka | null);
    setGuarantors((g as Guarantor[]) ?? []);
    setUpfront(f as MemberFee | null);
    setInst((i as Instalment[]) ?? []);
    setPayments((p as Payment[]) ?? []);
    if (!prefilled.current) {
      prefilled.current = true;
      setCost(String(request.requested_total_minor / 100));
      setPlanCode(planList.length === 1 ? planList[0].code : null);
    }
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const plan = plans.find((p) => p.code === planCode) ?? null;
  const c = shillingsToMinor(cost) ?? 0;
  const s = shillingsToMinor(savings) ?? 0;
  const o = plan && c > 0 ? offerNumbers(c, plan) : null;

  // Some plans are earned (3-month Duka Stock, Asset Finance, School Fees): fetch the client's check for the chosen plan.
  const [d90, setD90] = useState<PlanCheck | null>(null);
  const memberId = req?.member_id;
  useEffect(() => {
    if (!planCode || !memberId) return setD90(null);
    supabase.rpc('plan_eligibility', { p_member: memberId, p_plan: planCode })
      .then(({ data }) => setD90((data as PlanCheck)?.has_rules ? (data as PlanCheck) : null));
  }, [planCode, memberId]);
  const d90Problem = !d90 || !plan ? null
    : !d90.eligible ? d90.reasons.join('. ')
    : c > d90.cap_minor ? `${d90.label} for this client is up to ${formatKsh(d90.cap_minor)}.`
    : o && d90.max_weekly_minor != null && o.weekly > d90.max_weekly_minor ? `Weekly payment is above the ${formatKsh(d90.max_weekly_minor)} this client can take on. Lower the amount to about ${formatKsh(planFit(d90.max_weekly_minor, plan))}.`
    : null;
  const bookShare = planCode === 'duka_90' && d90 && o && d90.book_open_minor + o.owed > 0
    ? Math.round(((d90.book_3_month_minor + o.owed) / (d90.book_open_minor + o.owed)) * 100) : null;

  // Ask the database for the processing fee whenever the amount financed changes.
  const financed = o?.financed ?? 0;
  const productCode = req?.product_code;
  useEffect(() => {
    if (!productCode || financed <= 0) return setFee(null);
    let live = true;
    supabase.rpc('processing_fee_for', { p_product: productCode, p_amount_minor: financed })
      .then(({ data }) => { if (live) setFee(typeof data === 'number' ? data : null); });
    return () => { live = false; };
  }, [productCode, financed]);

  async function run(name: string, fn: string, args: Record<string, unknown>) {
    setError(null);
    setBusy(name);
    const { error: e } = await supabase.rpc(fn, args);
    setBusy(null);
    if (e) return setError(friendlyError(e));
    setReference('');
    setPayAmount('');
    await load();
  }

  function makeOffer() {
    if (!plan) return setError('Choose a plan.');
    if (c <= 0) return setError('Enter the confirmed cost in whole shillings.');
    if (product?.requires_3_months && saved3 !== 'yes') return setError(`${product.name} needs 3 months of saving.`);
    if (product && product.savings_multiple > 0 && !plan.staff_only && s <= 0) return setError('Enter the member’s total savings with their chama.');
    run('offer', 'make_offer', {
      p_request: id, p_plan: plan.code, p_cost_minor: c,
      p_saved_3_months: saved3 === 'yes', p_savings_minor: s > 0 ? s : null, p_note: note,
    });
  }

  function recordPayment() {
    const a = shillingsToMinor(payAmount);
    if (a == null || a <= 0) return setError('Enter the amount in whole shillings.');
    if (reference.trim().length < 4) return setError('Enter the receipt or transaction reference.');
    run('pay', 'record_stock_payment', { p_request: id, p_amount_minor: a, p_reference: reference.trim(), p_method: payMethod });
  }

  if (!req || !product) return <ScrollScreen title="Request" top={<TopSkeleton />}><Loading /></ScrollScreen>;

  const qard = product.structure === 'qard';
  const limit = savingsLimit(s, product.savings_multiple);
  const overLimit = !plan?.staff_only && s > 0 && c > limit;
  const outstanding = (req.sale_price_minor ?? 0) - req.paid_minor;
  const upfrontDue = upfront?.status === 'due';

  return (
    <ScrollScreen title={`${product.name} ${req.ref}`} onRefresh={load} top={<View style={{ gap: 14 }}>
      <TopTitle icon="person-outline" title={owner?.full_name ?? '—'} sub={[owner ? formatKenyanPhone(owner.phone) : null, duka ? `${duka.name}, ${duka.town}` : null].filter(Boolean).join(' · ')} />
      {req.sale_price_minor
        ? <TopFigure label="Left to pay" value={formatKsh(Math.max(outstanding, 0))} note={`of ${formatKsh(req.sale_price_minor)} · ${formatKsh(req.paid_minor)} paid`} />
        : <TopFigure label="Requested" value={formatKsh(req.requested_total_minor)} />}
      <TopChips items={[
        { label: STATUS_LABEL[req.status], done: true },
        ...(duka ? [{ icon: 'storefront-outline' as const, label: `Sells ${formatKsh(duka.daily_sales_minor)} a day` }] : []),
      ]} />
    </View>}>

      {req.sale_price_minor != null && (
        <Card>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {([
              [qard ? 'Amount' : 'Stock cost', req.cost_minor, false],
              ...(!qard ? [['Deposit', req.deposit_minor, false]] : []),
              [qard ? 'Processing fee' : 'Markup and fee', Number(req.markup_minor ?? 0) + Number(req.processing_fee_minor ?? 0), false],
              ['Member owes', req.sale_price_minor, true],
            ] as [string, number | null, boolean][]).map(([l, v, lime]) => (
              <View key={l} style={{ flexBasis: '47%', flexGrow: 1, borderRadius: 16, padding: 12, gap: 2, backgroundColor: lime ? H.gold : colors.fill }}>
                <Text style={{ fontSize: 12.5, color: lime ? H.bg : colors.muted }}>{l}</Text>
                <Text style={{ fontFamily: fonts.figure, fontSize: 18, color: lime ? H.bg : colors.ink }}>{formatKsh(v)}</Text>
              </View>
            ))}
          </View>
          {!qard && <Row label="Markup" value={formatKsh(req.markup_minor)} />}
          <Row label="Processing fee" value={formatKsh(req.processing_fee_minor)} />
          <Row label="Paid" value={formatKsh(req.paid_minor)} />
          <Row label="Outstanding" value={formatKsh(outstanding)} strong />
          {req.eligibility && (
            <Row label="Savings checked" value={`${formatKsh(req.eligibility.savings_minor)}${req.eligibility.saved_3_months ? ' · 3 months' : ''}`} />
          )}
          {req.offer_expires_at && req.status === 'offered' && <Row label="Offer expires" value={formatDate(req.offer_expires_at)} />}
        </Card>
      )}

      <Heading>What they asked for</Heading>
      <Card>
        {!qard && <Row label="Supplier" value={req.supplier_name} />}
        {req.supplier_phone && <Row label="Supplier phone" value={req.supplier_phone} />}
        <Row label={qard ? 'Send to' : 'Pay supplier via'} value={qard ? formatKenyanPhone(req.supplier_payment) : req.supplier_payment} />
        {req.items.map((it, k) => (
          <Row key={k} label={qard ? `For: ${it.name}` : `${it.qty} × ${it.name} @ ${formatKsh(it.unit_cost_minor)}`} value={formatKsh(it.qty * it.unit_cost_minor)} />
        ))}
        <Row label="Requested total" value={formatKsh(req.requested_total_minor)} strong />
        {req.member_note && <Body>“{req.member_note}”</Body>}
      </Card>

      {guarantors.length > 0 && (
        <>
          <Heading>Guarantors</Heading>
          <Card>
            {guarantors.map((x) => (
              <Row key={x.role} label={`${GUARANTOR_LABEL[x.role]}${x.relationship ? ` (${x.relationship})` : ''}`}
                value={`${x.full_name} · ${formatKenyanPhone(x.phone)}`} />
            ))}
          </Card>
          <Body muted>Call each guarantor to confirm before making an offer.</Body>
        </>
      )}

      {req.status === 'requested' && (
        <>
          <Heading>Make an offer</Heading>
          <Body muted>{qard ? 'Check the member’s savings with their chama first.' : 'Confirm the real cost with the supplier and the member’s savings with their chama first.'}</Body>
          {plans.length > 1 && (
            <Segmented label="Plan" options={plans.map((p) => ({ value: p.code, label: `${p.name.split(' · ')[0]} · ${p.markup_bps / 100}%` }))}
              value={planCode} onChange={setPlanCode} />
          )}
          {plans.length === 1 && <Body>{plans[0].name}</Body>}
          <Field label={qard ? 'Amount (KSh)' : 'Confirmed stock cost (KSh)'} value={cost} onChangeText={setCost} keyboardType="number-pad" />
          {product.savings_multiple > 0 && !plan?.staff_only && (
            <Field label="Member’s total chama savings (KSh)" value={savings} onChangeText={setSavings} keyboardType="number-pad"
              hint={s > 0 ? `Qualifies for up to ${formatKsh(limit)} (${product.savings_multiple}x savings)` : `They can get up to ${product.savings_multiple}x their savings.`} />
          )}
          {product.requires_3_months && (
            <Segmented label="Saved with the chama for at least 3 months?" options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]}
              value={saved3} onChange={setSaved3} />
          )}
          <Field label="Note to member (optional)" value={note} onChangeText={setNote} />
          {d90 && (
            <Card style={d90Problem ? { backgroundColor: colors.dangerSoft } : undefined}>
              <Row label="Duka Stock orders paid off" value={String(d90.completed_orders)} />
              <Row label={`Most for this ${d90.label} order`} value={formatKsh(d90.cap_minor)} />
              {d90.max_weekly_minor != null && <Row label="Largest weekly payment allowed" value={formatKsh(d90.max_weekly_minor)} />}
              {bookShare != null && <Row label="3-month orders as share of money out" value={`${bookShare}%`} />}
              {d90Problem && <ErrorText>{d90Problem}</ErrorText>}
              {!d90Problem && bookShare != null && bookShare > 20 && (
                <Body muted>{'Above the 20% guide for 3-month orders. Money in 30-day orders turns over three times faster.'}</Body>
              )}
            </Card>
          )}
          {o && (
            <Card style={overLimit ? { backgroundColor: colors.dangerSoft } : undefined}>
              {!qard && <Row label="Deposit (paid upfront)" value={formatKsh(o.deposit)} />}
              <Row label="Pesara finances" value={formatKsh(o.financed)} />
              {!qard && <Row label="Markup" value={formatKsh(o.markup)} />}
              <Row label="Processing fee (paid upfront)" value={fee != null ? formatKsh(fee) : '…'} />
              <Row label="Upfront total" value={fee != null ? formatKsh(o.deposit + fee) : '…'} strong />
              <Row label="Member owes after payout" value={formatKsh(o.owed)} strong />
              <Row label={`${plan!.weeks} weekly payments of about`} value={formatKsh(o.weekly)} />
              {duka && duka.daily_sales_minor > 0 && (
                <Row label="Weekly payment vs a week's sales" value={`${Math.round((o.weekly / (duka.daily_sales_minor * 7)) * 100)}%`} />
              )}
              {overLimit && <ErrorText>{`Over the savings limit of ${formatKsh(limit)}.`}</ErrorText>}
            </Card>
          )}
          <Button label="Send offer" onPress={makeOffer} loading={busy === 'offer'} disabled={overLimit || !!d90Problem} />
          <Field label="Reason (to reject)" value={reference} onChangeText={setReference} />
          <Button label="Reject request" variant="ghost" onPress={() => run('reject', 'reject_stock_request', { p_request: id, p_reason: reference })} loading={busy === 'reject'} />
        </>
      )}


      {upfront && (
        <>
          <Heading>Upfront payment</Heading>
          <Card>
            {upfront.breakdown.map((b, k) => <Row key={k} label={b.label} value={formatKsh(b.amount_minor)} />)}
            <Row label="Total" value={formatKsh(upfront.amount_minor)} strong />
            <Pill label={upfront.status === 'due' ? 'Not paid yet' : upfront.status === 'paid' ? `Paid · ${upfront.reference}` : 'Waived'}
              tone={upfront.status === 'due' ? 'warn' : 'good'} />
          </Card>
          {upfrontDue && (
            <>
              <Body muted>For cash or bank payments only.</Body>
              <Segmented<Method> label="Method" options={[{ value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Bank' }, { value: 'mpesa', label: 'M-Pesa (manual)' }]} value={payMethod} onChange={setPayMethod} />
              <Field label="Receipt / reference" value={reference} onChangeText={setReference} autoCapitalize="characters" />
              <Button label={`Record ${formatKsh(upfront.amount_minor)} received`} variant="ghost"
                onPress={() => run('fee', 'record_fee_payment', { p_fee: upfront.id, p_amount_minor: upfront.amount_minor, p_reference: reference.trim(), p_method: payMethod })}
                loading={busy === 'fee'} />
            </>
          )}
        </>
      )}

      {req.status === 'accepted' && !upfrontDue && (
        <>
          <Heading>{qard ? 'Send the money' : 'Pay the supplier'}</Heading>
          <Body muted>{qard
            ? `Send ${formatKsh(req.cost_minor)} to ${formatKenyanPhone(req.supplier_payment)}, then enter the M-Pesa reference.`
            : `Pay ${formatKsh(req.cost_minor)} to ${req.supplier_payment}, then enter the transaction reference.`}</Body>
          <Field label="Payment reference" value={reference} onChangeText={setReference} autoCapitalize="characters" />
          <Segmented<'kcb' | 'staff'> label="Paid from" value={paidFrom} onChange={setPaidFrom}
            options={[{ value: 'kcb', label: 'Pesara KCB' }, { value: 'staff', label: 'Staff M-Pesa (owed back)' }]} />
          <Field label="Transaction charge (KSh)" value={charge} onChangeText={setCharge} keyboardType="number-pad" placeholder="e.g. 69" />
          <Button label={qard ? 'Money sent' : 'Supplier paid'} onPress={() => run('supplier', 'mark_supplier_paid_from', {
            p_request: id, p_reference: reference, p_paid_from: paidFrom, p_fee_minor: shillingsToMinor(charge || '0') ?? 0,
          })} loading={busy === 'supplier'} />
        </>
      )}
      {req.status === 'accepted' && upfrontDue && (
        <Body muted>Waiting for the upfront payment.</Body>
      )}

      {['requested', 'offered', 'accepted'].includes(req.status) && (
        <CancelRefundCard requestId={id} depositMinor={req.deposit_minor ?? 0} feeMinor={req.processing_fee_minor ?? 0}
          upfrontPaid={upfront?.status === 'paid'} onDone={load} />
      )}

      {req.status === 'supplier_paid' && (
        <Button label="Mark stock delivered" variant="ghost" onPress={() => run('deliver', 'confirm_stock_delivered', { p_request: id })} loading={busy === 'deliver'} />
      )}

      {(req.status === 'supplier_paid' || req.status === 'delivered') && outstanding > 0 && (
        <>
          <Heading>Record a payment</Heading>
          <Body muted>For cash or bank payments only.</Body>
          <Field label="Amount (KSh)" value={payAmount} onChangeText={setPayAmount} keyboardType="number-pad" />
          <Segmented<Method> label="Method" options={[{ value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Bank' }, { value: 'mpesa', label: 'M-Pesa (manual)' }]} value={payMethod} onChange={setPayMethod} />
          <Field label="Receipt / reference" value={reference} onChangeText={setReference} autoCapitalize="characters" />
          <Button label="Record payment" onPress={recordPayment} loading={busy === 'pay'} />
        </>
      )}

      {inst.length > 0 && (
        <>
          <DownloadButton label="Download statement (PDF)" run={() => downloadStatement(String(id))} />
          <Heading>Schedule</Heading>
          <Card>
            <Table columns={[{ label: 'Week due' }, { label: 'Due', width: 72 }, { label: 'Paid', width: 72 }]}
              rows={inst.map((i) => ({ key: String(i.id), cells: [`${i.seq}. ${formatDate(i.due_date)}`, formatAmount(i.amount_minor), formatAmount(i.paid_minor)],
                sub: Number(i.paid_minor) >= Number(i.amount_minor) ? 'Paid' : Number(i.paid_minor) > 0 ? 'Part paid' : undefined }))}
              total={['Total', formatAmount(inst.reduce((a, i) => a + Number(i.amount_minor), 0)), formatAmount(inst.reduce((a, i) => a + Number(i.paid_minor), 0))]} />
            <Body muted>Amounts in KSh.</Body>
          </Card>
        </>
      )}
      {payments.length > 0 && (
        <>
          <Heading>Payments</Heading>
          <Card>
            <Table columns={[{ label: 'Date and reference' }, { label: 'KSh', width: 80 }]}
              rows={payments.map((p) => ({ key: String(p.id), cells: [formatDate(p.received_at), formatAmount(p.amount_minor)], sub: `${plain(p.method)} · ${p.reference}` }))}
              total={['Total', formatAmount(payments.reduce((a, p) => a + Number(p.amount_minor), 0))]} />
          </Card>
        </>
      )}
      {['offered', 'accepted', 'supplier_paid', 'delivered'].includes(req.status) && <ContractsCard requestId={req.id} staff />}
      {['accepted', 'supplier_paid', 'delivered', 'completed', 'written_off'].includes(req.status) && <ReceiptsCard requestId={req.id} />}
      <Card><Heading>Notes</Heading><OrderNotes requestId={req.id} /></Card>
      {['supplier_paid', 'delivered', 'completed', 'written_off'].includes(req.status) && <Button label="Proof for audit" icon="shield-checkmark-outline" variant="ghost" onPress={() => router.push({ pathname: '/admin/proof/[id]', params: { id: req.id } })} />}
      {['supplier_paid', 'delivered'].includes(req.status) && (req.sale_price_minor ?? 0) - req.paid_minor > 0 && (
        <WriteOffCard requestId={req.id} owed={(req.sale_price_minor ?? 0) - req.paid_minor} onDone={load} />
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </ScrollScreen>
  );
}
