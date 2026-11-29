import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { Body, Button, Card, ErrorText, Field, Heading, Loading, Pill, Row, ScrollScreen, Segmented } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { formatDate, formatKsh, shillingsToMinor } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { STATUS_LABEL, type Duka, type Instalment, type StockRequest } from '@/lib/types';

type Freq = 'daily' | 'weekly' | 'monthly';
type Method = 'cash' | 'bank' | 'mpesa';
type Payment = { id: string; amount_minor: number; method: string; reference: string; received_at: string };
type Owner = { full_name: string | null; phone: string };

export default function AdminStock() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [req, setReq] = useState<StockRequest | null>(null);
  const [owner, setOwner] = useState<Owner | null>(null);
  const [duka, setDuka] = useState<Duka | null>(null);
  const [inst, setInst] = useState<Instalment[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Offer form
  const [cost, setCost] = useState('');
  const [markup, setMarkup] = useState('');
  const [count, setCount] = useState('4');
  const [freq, setFreq] = useState<Freq>('weekly');
  const [firstDue, setFirstDue] = useState('');
  const [validDays, setValidDays] = useState('3');
  const [note, setNote] = useState('');
  // Other actions
  const [reference, setReference] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<Method>('cash');

  const prefilled = useRef(false);
  const load = useCallback(async () => {
    const { data: r } = await supabase.from('stock_requests').select('*').eq('id', id).single();
    const request = r as StockRequest;
    setReq(request);
    if (!prefilled.current) {
      prefilled.current = true;
      setCost(String(request.requested_total_minor / 100));
    }
    const [{ data: o }, { data: d }, { data: i }, { data: p }] = await Promise.all([
      supabase.from('profiles').select('full_name, phone').eq('id', request.member_id).single(),
      supabase.from('dukas').select('*').eq('owner_id', request.member_id).single(),
      supabase.from('stock_instalments').select('*').eq('request_id', id).order('seq'),
      supabase.from('stock_payments').select('*').eq('request_id', id).order('received_at'),
    ]);
    setOwner(o as Owner);
    setDuka(d as Duka);
    setInst((i as Instalment[]) ?? []);
    setPayments((p as Payment[]) ?? []);
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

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
    const c = shillingsToMinor(cost);
    const m = shillingsToMinor(markup || '0');
    if (c == null || m == null) return setError('Cost and markup must be whole shillings.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDue)) return setError('First payment date must be YYYY-MM-DD.');
    run('offer', 'make_stock_offer', {
      p_request: id, p_cost_minor: c, p_markup_minor: m, p_instalments: Number(count),
      p_frequency: freq, p_first_due: firstDue, p_valid_days: Number(validDays), p_note: note,
    });
  }

  function recordPayment() {
    const a = shillingsToMinor(payAmount);
    if (a == null || a <= 0) return setError('Enter the amount in whole shillings.');
    if (reference.trim().length < 4) return setError('Enter the receipt or transaction reference.');
    run('pay', 'record_stock_payment', { p_request: id, p_amount_minor: a, p_reference: reference.trim(), p_method: payMethod });
  }

  if (!req) return <ScrollScreen title="Stock order"><Loading /></ScrollScreen>;

  const c = shillingsToMinor(cost) ?? 0;
  const m = shillingsToMinor(markup || '0') ?? 0;
  const n = Number(count) || 1;
  const perInstalment = Math.floor((c + m) / 100 / n) * 100;
  const outstanding = (req.sale_price_minor ?? 0) - req.paid_minor;

  return (
    <ScrollScreen title={`Order ${req.ref}`}>
      <Pill label={STATUS_LABEL[req.status]} />
      <Card>
        <Row label="Member" value={owner?.full_name ?? '—'} />
        <Row label="Phone" value={owner ? formatKenyanPhone(owner.phone) : '—'} />
        {duka && <Row label="Duka" value={`${duka.name}, ${duka.town}`} />}
        {duka && <Row label="Daily sales (stated)" value={formatKsh(duka.daily_sales_minor)} />}
      </Card>

      <Heading>Request</Heading>
      <Card>
        <Row label="Supplier" value={req.supplier_name} />
        {req.supplier_phone && <Row label="Supplier phone" value={req.supplier_phone} />}
        <Row label="Pay supplier via" value={req.supplier_payment} />
        {req.items.map((it, k) => (
          <Row key={k} label={`${it.qty} × ${it.name} @ ${formatKsh(it.unit_cost_minor)}`} value={formatKsh(it.qty * it.unit_cost_minor)} />
        ))}
        <Row label="Requested total" value={formatKsh(req.requested_total_minor)} strong />
        {req.member_note && <Body>“{req.member_note}”</Body>}
      </Card>

      {req.status === 'requested' && (
        <>
          <Heading>Make an offer</Heading>
          <Body muted>Confirm the real cost with the supplier first. The markup is a fixed amount and cannot change after the member accepts.</Body>
          <Field label="Stock cost (KSh)" value={cost} onChangeText={setCost} keyboardType="number-pad" />
          <Field label="Pesara markup (KSh)" value={markup} onChangeText={setMarkup} keyboardType="number-pad" />
          <Field label="Number of instalments" value={count} onChangeText={setCount} keyboardType="number-pad" />
          <Segmented<Freq> label="Paid every" options={[{ value: 'daily', label: 'Day' }, { value: 'weekly', label: 'Week' }, { value: 'monthly', label: 'Month' }]} value={freq} onChange={setFreq} />
          <Field label="First payment date (YYYY-MM-DD)" value={firstDue} onChangeText={setFirstDue} placeholder="2026-12-07" />
          <Field label="Offer open for (days)" value={validDays} onChangeText={setValidDays} keyboardType="number-pad" />
          <Field label="Note to member (optional)" value={note} onChangeText={setNote} />
          <Card>
            <Row label="Member pays in total" value={formatKsh(c + m)} strong />
            <Row label="About each instalment" value={formatKsh(perInstalment)} />
            {duka && duka.daily_sales_minor > 0 && freq === 'daily' && (
              <Row label="Share of daily sales" value={`${Math.round((perInstalment / duka.daily_sales_minor) * 100)}%`} />
            )}
          </Card>
          <Button label="Send offer" onPress={makeOffer} loading={busy === 'offer'} />
          <Field label="Reason (to reject)" value={reference} onChangeText={setReference} />
          <Button label="Reject request" variant="ghost" onPress={() => run('reject', 'reject_stock_request', { p_request: id, p_reason: reference })} loading={busy === 'reject'} />
        </>
      )}

      {req.sale_price_minor != null && (
        <Card>
          <Row label="Cost" value={formatKsh(req.cost_minor)} />
          <Row label="Markup" value={formatKsh(req.markup_minor)} />
          <Row label="Sale price" value={formatKsh(req.sale_price_minor)} strong />
          <Row label="Paid" value={formatKsh(req.paid_minor)} />
          <Row label="Outstanding" value={formatKsh(outstanding)} strong />
          {req.offer_expires_at && req.status === 'offered' && <Row label="Offer expires" value={formatDate(req.offer_expires_at)} />}
        </Card>
      )}

      {req.status === 'accepted' && (
        <>
          <Heading>Pay the supplier</Heading>
          <Body muted>Pay {formatKsh(req.cost_minor)} to {req.supplier_payment}, then enter the transaction reference.</Body>
          <Field label="Payment reference" value={reference} onChangeText={setReference} autoCapitalize="characters" />
          <Button label="Supplier paid" onPress={() => run('supplier', 'mark_supplier_paid', { p_request: id, p_reference: reference })} loading={busy === 'supplier'} />
        </>
      )}

      {req.status === 'supplier_paid' && (
        <Button label="Mark stock delivered" variant="ghost" onPress={() => run('deliver', 'confirm_stock_delivered', { p_request: id })} loading={busy === 'deliver'} />
      )}

      {(req.status === 'supplier_paid' || req.status === 'delivered') && outstanding > 0 && (
        <>
          <Heading>Record a payment</Heading>
          <Body muted>M-Pesa payments from the app are recorded automatically. Use this for cash or bank payments.</Body>
          <Field label="Amount (KSh)" value={payAmount} onChangeText={setPayAmount} keyboardType="number-pad" />
          <Segmented<Method> label="Method" options={[{ value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Bank' }, { value: 'mpesa', label: 'M-Pesa (manual)' }]} value={payMethod} onChange={setPayMethod} />
          <Field label="Receipt / reference" value={reference} onChangeText={setReference} autoCapitalize="characters" />
          <Button label="Record payment" onPress={recordPayment} loading={busy === 'pay'} />
        </>
      )}

      {inst.length > 0 && (
        <>
          <Heading>Schedule</Heading>
          <Card>
            {inst.map((i) => (
              <Row key={i.id} label={`${i.seq}. ${formatDate(i.due_date)}`} value={`${formatKsh(i.paid_minor)} / ${formatKsh(i.amount_minor)}`} />
            ))}
          </Card>
        </>
      )}
      {payments.length > 0 && (
        <>
          <Heading>Payments</Heading>
          <Card>
            {payments.map((p) => (
              <Row key={p.id} label={`${formatDate(p.received_at)} · ${p.method} · ${p.reference}`} value={formatKsh(p.amount_minor)} />
            ))}
          </Card>
        </>
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </ScrollScreen>
  );
}
