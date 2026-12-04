import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Pill, Row, ScrollScreen, Segmented } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { ContractsCard } from '@/components/contract-view';
import { EXPRESS_PLANS, OPEN_PLANS, duka90Fit, expressQuote, type Duka90, type ExpressPlan } from '@/lib/express';
import { formatDate, formatKsh, shillingsToMinor } from '@/lib/money';
import { formatKenyanPhone, normalizeKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { useT } from '@/lib/i18n';
import { usePayTo } from '@/lib/pay-to';
import { shortKsh, TopChips, TopStats, TopTitle } from '@/components/top';

type Order = {
  id: string; ref: string; status: string; express: boolean; supplier_name: string;
  cost_minor: number; deposit_minor: number; markup_minor: number; processing_fee_minor: number | null;
  sale_price_minor: number; paid_minor: number; instalment_count: number; offer_expires_at: string | null;
  upfront: { id: string; amount_minor: number; status: string; checking: boolean } | null;
  next_due: { due_date: string; amount_minor: number } | null;
};
type Found = {
  member_id: string; full_name: string | null; phone: string; status: string; is_self: boolean;
  duka: { name: string; town: string; main_supplier: string | null; daily_sales_minor?: number } | null;
  express: { limit_minor: number; savings_minor: number; orders_completed: number; cap_minor: number; hold: string | null; route: 'chama' | 'business' | null; takings_minor: number | null; registration_due_minor?: number };
  business: { monthly_takings_minor: number; evidence: string; guarantor_name: string; guarantor_phone: string; guarantor_relationship: string; checked_at: string } | null;
  chama: { chama_name: string; treasurer_name: string; treasurer_phone: string; amount_minor: number; checked_at: string } | null;
  savings: { balance_minor: number; locked_minor: number; available_minor: number; pending_withdrawal_minor: number };
  guarantor: { full_name: string; phone: string } | null;
  order: Order | null;
};
type Item = { name: string; qty: string; price: string };
const EMPTY_ITEM: Item = { name: '', qty: '1', price: '' };

// Duka Stock Express: the officer places a pre-approved stock order with the member present.
export default function Express() {
  const t = useT();
  const PAY_TO = usePayTo().text;
  const params = useLocalSearchParams<{ phone?: string }>();
  const [phone, setPhone] = useState(params.phone ? formatKenyanPhone(params.phone) : '');
  const [found, setFound] = useState<Found | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [sales, setSales] = useState('');

  const [supplier, setSupplier] = useState('');
  const [supplierPay, setSupplierPay] = useState('');
  const [items, setItems] = useState<Item[]>([{ ...EMPTY_ITEM }]);
  const [plan, setPlan] = useState<ExpressPlan>('duka_30');
  const [gName, setGName] = useState('');
  const [gPhone, setGPhone] = useState('');
  const [code, setCode] = useState('');
  const [amount, setAmount] = useState('');
  const [cSav, setCSav] = useState('');
  const [cName, setCName] = useState('');
  const [tName, setTName] = useState('');
  const [tPhone, setTPhone] = useState('');
  const [showChama, setShowChama] = useState(false);
  const [route, setRoute] = useState<'chama' | 'business'>('chama');
  const [takings, setTakings] = useState('');
  const [evidence, setEvidence] = useState<'mpesa_statement' | 'till' | 'wholesaler'>('mpesa_statement');
  const [bNote, setBNote] = useState('');
  const [pgName, setPgName] = useState('');
  const [pgPhone, setPgPhone] = useState('');
  const [pgRel, setPgRel] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [d90, setD90] = useState<Duka90 | null>(null);

  const setItem = (i: number, patch: Partial<Item>) => setItems((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const itemTotal = (x: Item) => (shillingsToMinor(x.price || '0') ?? 0) * (/^\d{1,4}$/.test(x.qty) ? Number(x.qty) : 0);
  const total = items.reduce((s, x) => s + itemTotal(x), 0);
  const quote = total > 0 ? expressQuote(total, plan) : null;

  async function find(p = phone) {
    setError(null); setNotFound(false);
    const n = normalizeKenyanPhone(p);
    if (!n) return setError(t('Enter the member’s phone number, e.g. 0712 345 678.'));
    setBusy(true);
    const { data, error: e } = await supabase.rpc('officer_find_member', { p_phone: n });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    const f = data as Found | null;
    setFound(f);
    setNotFound(!f);
    setD90(null); setPlan('duka_30');
    if (f) {
      supabase.rpc('duka90_eligibility', { p_member: f.member_id }).then(({ data }) => setD90((data as Duka90) ?? null));
      setSupplier(f.duka?.main_supplier ?? '');
      setGName(f.guarantor?.full_name ?? '');
      setGPhone(f.guarantor ? formatKenyanPhone(f.guarantor.phone) : '');
      setCode(''); setAmount('');
      setCName(f.chama?.chama_name ?? ''); setTName(f.chama?.treasurer_name ?? '');
      setTPhone(f.chama ? formatKenyanPhone(f.chama.treasurer_phone) : ''); setCSav('');
      setShowChama(!f.chama && !f.business);
      setRoute(f.business && !f.chama ? 'business' : 'chama');
      setTakings(''); setBNote('');
      setPgName(f.business?.guarantor_name ?? ''); setPgPhone(f.business ? formatKenyanPhone(f.business.guarantor_phone) : '');
      setPgRel(f.business?.guarantor_relationship ?? '');
      if (f.express.route === 'business' && f.business) {
        setGName(f.business.guarantor_name); setGPhone(formatKenyanPhone(f.business.guarantor_phone));
      }
    }
  }
  const refresh = () => found && find(found.phone);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (params.phone) find(params.phone); }, [params.phone]);

  async function placeOrder() {
    if (!found) return;
    setError(null);
    const list = items.filter((x) => x.name.trim() || x.price.trim());
    if (list.length === 0 || list.some((x) => x.name.trim().length < 2 || itemTotal(x) <= 0)) {
      return setError(t('Each item needs a name, a quantity and a price.'));
    }
    const g = gName.trim() || gPhone.trim() ? { full_name: gName.trim(), phone: normalizeKenyanPhone(gPhone) ?? '' } : null;
    const needSales = !!found.duka && !Number(found.duka.daily_sales_minor);
    const daily = needSales ? shillingsToMinor(sales) : null;
    if (needSales && (!daily || daily < 10000)) return setError(t('Enter what they sell on a normal day, in shillings.'));
    setBusy(true);
    if (daily) {
      const { error: se } = await supabase.rpc('set_daily_sales', { p_member: found.member_id, p_daily_minor: daily });
      if (se) { setBusy(false); return setError(friendlyError(se)); }
    }
    const { error: e } = await supabase.rpc('officer_express_order', {
      p_member: found.member_id, p_supplier_name: supplier, p_supplier_payment: supplierPay,
      p_items: list.map((x) => ({ name: x.name.trim(), qty: Number(x.qty), unit_cost_minor: shillingsToMinor(x.price) })),
      p_plan: plan, p_guarantor: g,
    });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setItems([{ ...EMPTY_ITEM }]); setSupplierPay('');
    refresh();
  }

  async function accept(id: string) {
    setError(null); setBusy(true);
    const { error: e } = await supabase.rpc('officer_accept_express', { p_request: id });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    refresh();
  }

  async function sendPayment(o: Order, upfront: boolean) {
    if (!found) return;
    setError(null);
    const ref = code.replace(/\s/g, '').toUpperCase();
    if (!/^[A-Z0-9]{10}$/.test(ref)) return setError(t('The M-Pesa code has 10 letters and numbers, e.g. UKU754JAHB.'));
    const amt = upfront ? o.upfront!.amount_minor : shillingsToMinor(amount || '0') ?? 0;
    if (amt <= 0) return setError(t('Enter the amount paid.'));
    setBusy(true);
    const { error: e } = await supabase.rpc('officer_submit_claim', {
      p_member: found.member_id, p_fee: upfront ? o.upfront!.id : null, p_request: upfront ? null : o.id, p_amount_minor: amt, p_ref: ref,
    });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setCode(''); setAmount('');
    refresh();
  }

  async function recordChama() {
    if (!found) return;
    setError(null); setMsg(null);
    const amt = shillingsToMinor(cSav || '');
    if (amt == null) return setError(t('Enter her chama savings in whole shillings.'));
    const tp = normalizeKenyanPhone(tPhone);
    if (!tp) return setError(t('Enter the treasurer’s phone number.'));
    setBusy(true);
    const { error: e } = await supabase.rpc('record_chama_savings', {
      p_member: found.member_id, p_amount_minor: amt, p_chama: cName, p_treasurer_name: tName, p_treasurer_phone: tp,
    });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setMsg(t('Recorded. The treasurer gets an SMS to confirm it.'));
    refresh();
  }

  async function recordBusiness() {
    if (!found) return;
    setError(null); setMsg(null);
    const tk = shillingsToMinor(takings || '');
    if (!tk) return setError(t('Enter about how much her business takes in a month.'));
    const gp = normalizeKenyanPhone(pgPhone);
    if (!gp) return setError(t('Enter the guarantor’s phone number.'));
    setBusy(true);
    const { error: e } = await supabase.rpc('record_business_check', {
      p_member: found.member_id, p_monthly_takings_minor: tk, p_evidence: evidence, p_note: bNote,
      p_guarantor_name: pgName, p_guarantor_phone: gp, p_relationship: pgRel,
    });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setMsg(t('Recorded. The guarantor gets an SMS.'));
    refresh();
  }

  async function requestRefund(amt: number) {
    if (!found) return;
    setError(null); setMsg(null); setBusy(true);
    const { error: e } = await supabase.rpc('request_savings_withdrawal', { p_member: found.member_id, p_amount_minor: amt });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setMsg(t('Sent to finance: refund {amount} to {phone}.', { amount: formatKsh(amt), phone: formatKenyanPhone(found.phone) }));
    refresh();
  }

  const o = found?.order ?? null;
  const sv = found?.savings;
  const refundable = sv ? Math.max(sv.balance_minor - sv.pending_withdrawal_minor, 0) : 0;
  const weekly = o ? Math.ceil(o.sale_price_minor / 100 / o.instalment_count) * 100 : 0;

  return (
    <ScrollScreen title="Duka Stock Express" onRefresh={() => (found ? find(found.phone) : undefined)} top={found
      ? <View style={{ gap: 14 }}>
        <TopTitle icon="person-outline" title={found.full_name ?? formatKenyanPhone(found.phone)} sub={found.duka ? `${found.duka.name} · ${found.duka.town}` : undefined} />
        <TopStats items={[
          { label: t('Can order up to'), value: shortKsh(found.express.cap_minor), lime: true },
          { label: t('Orders paid off'), value: String(found.express.orders_completed) },
          { label: found.chama ? t('Chama savings') : t('Takings a month'), value: found.chama ? shortKsh(found.chama.amount_minor) : found.business ? shortKsh(found.business.monthly_takings_minor) : '–' },
        ]} />
      </View>
      : <View style={{ gap: 14 }}>
        <TopTitle icon="flash-outline" title={t('Stock the same day')} sub={t('Find the member by phone number.')} />
        <TopChips items={[
          { icon: 'people-outline', label: t('5 × chama savings') },
          { icon: 'trending-up-outline', label: t('Or ½ month’s takings') },
          { icon: 'wallet-outline', label: t('15% deposit') },
          { icon: 'pricetag-outline', label: t('Fixed price') },
        ]} />
      </View>}>
      <Card>
        <Field label={t('Member’s phone number')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0712 345 678"
          onSubmitEditing={() => find()} />
        <Button label={t('Find member')} onPress={() => find()} loading={busy && !found} />
        {notFound && <Body muted>{t('No member with that number. Register them first.')}</Body>}
      </Card>

      {found && (
        <Card>
          {found.chama && (
            <Row label={t('Chama savings ({chama}, {date})', { chama: found.chama.chama_name, date: formatDate(found.chama.checked_at) })} value={formatKsh(found.chama.amount_minor)} />
          )}
          {found.business && (
            <Row label={t('Business takings a month (checked {date})', { date: formatDate(found.business.checked_at) })} value={formatKsh(found.business.monthly_takings_minor)} />
          )}
          {!found.chama && !found.business && <Row label={t('Chama savings or business check')} value={t('Not recorded yet')} />}
          {!showChama && <Button label={t('Update chama savings or business check')} variant="ghost" onPress={() => setShowChama(true)} />}
          {showChama && (
            <View style={{ gap: 10 }}>
              <Segmented<'chama' | 'business'> label={t('Does she belong to a chama?')} value={route} onChange={setRoute}
                options={[{ value: 'chama', label: t('Yes, a chama') }, { value: 'business', label: t('No chama') }]} />
              {route === 'chama' ? (
                <>
                  <Body muted>{t('Ask the treasurer her chama savings. The treasurer gets an SMS to confirm. Limit: 5 times savings.')}</Body>
                  <Field label={t('Her chama savings (KSh)')} value={cSav} onChangeText={setCSav} keyboardType="number-pad" />
                  <Field label={t('Chama name')} value={cName} onChangeText={setCName} />
                  <Field label={t('Treasurer: full name')} value={tName} onChangeText={setTName} />
                  <Field label={t('Treasurer: phone')} value={tPhone} onChangeText={setTPhone} keyboardType="phone-pad" />
                  <Button label={t('Record chama savings')} variant="accent" onPress={recordChama} loading={busy} />
                </>
              ) : (
                <>
                  <Body muted>{t('Check 3 months of M-Pesa or till takings. Limit: half a month’s takings. Add a guarantor.')}</Body>
                  <Segmented<'mpesa_statement' | 'till' | 'wholesaler'> label={t('How you checked')} value={evidence} onChange={setEvidence}
                    options={[{ value: 'mpesa_statement', label: t('M-Pesa statement') }, { value: 'till', label: t('Till takings') }, { value: 'wholesaler', label: t('Wholesaler') }]} />
                  <Field label={t('Her business takes about (KSh a month)')} value={takings} onChangeText={setTakings} keyboardType="number-pad" />
                  <Field label={t('Note (optional)')} value={bNote} onChangeText={setBNote} placeholder={t('e.g. 3 statements, steady 20k a month')} />
                  <Field label={t('Guarantor: full name')} value={pgName} onChangeText={setPgName} />
                  <Field label={t('Guarantor: phone')} value={pgPhone} onChangeText={setPgPhone} keyboardType="phone-pad" />
                  <Field label={t('How they know her')} value={pgRel} onChangeText={setPgRel} placeholder={t('e.g. brother, landlord, stage chairman')} />
                  <Button label={t('Record business check')} variant="accent" onPress={recordBusiness} loading={busy} />
                </>
              )}
            </View>
          )}
          {msg && <Text style={{ color: colors.good, fontWeight: '700' }}>{msg}</Text>}
          {found.express.hold ? (
            <Pill label={t(found.express.hold)} tone="warn" />
          ) : (
            <Row label={t('Can order up to')} value={formatKsh(found.express.limit_minor)} strong />
          )}
        </Card>
      )}

      {found && !o && !found.express.hold && (
        <Card>
          <Heading>{t('New order')}</Heading>
          {found.duka && !Number(found.duka.daily_sales_minor) && (
            <Field label={t('Sales a day (KSh)')} value={sales} onChangeText={setSales} keyboardType="numeric" placeholder="3,000" hint={t('What they sell on a normal day. A rough figure is fine.')} />
          )}
          <Field label={t('Wholesaler')} value={supplier} onChangeText={setSupplier} placeholder={t('e.g. Bidco Eastleigh')} />
          <Field label={t('How Pesara pays them')} value={supplierPay} onChangeText={setSupplierPay} placeholder={t('Till 123456, or Paybill and account, or phone')} />
          {items.map((x, i) => (
            <View key={i} style={{ gap: 8, paddingTop: i ? 10 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
              <Field label={t('Item {n}', { n: i + 1 })} value={x.name} onChangeText={(v) => setItem(i, { name: v })} placeholder={t('e.g. Unga 2kg bale')} />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}><Field label={t('Quantity')} value={x.qty} onChangeText={(v) => setItem(i, { qty: v })} keyboardType="number-pad" /></View>
                <View style={{ flex: 2 }}><Field label={t('Price each (KSh)')} value={x.price} onChangeText={(v) => setItem(i, { price: v })} keyboardType="number-pad" /></View>
              </View>
              {items.length > 1 && <Button label={t('Remove item')} variant="ghost" onPress={() => setItems((all) => all.filter((_, j) => j !== i))} />}
            </View>
          ))}
          <Button label={t('Add item')} variant="ghost" icon="add" onPress={() => setItems((all) => [...all, { ...EMPTY_ITEM }])} />
          <Segmented<ExpressPlan> label={t('Pay back over')} value={plan} onChange={setPlan}
            options={[...OPEN_PLANS, ...(d90?.eligible ? ['duka_90' as ExpressPlan] : [])].map((k) => ({ value: k, label: t(EXPRESS_PLANS[k].label) }))} />
          {d90?.eligible && plan !== 'duka_90' && (
            <Body muted>{t('3-month Duka Stock unlocked: up to {cap}, weekly up to {weekly}.', { cap: formatKsh(d90.cap_minor), weekly: formatKsh(d90.max_weekly_minor) })}</Body>
          )}
          {plan === 'duka_90' && d90 && quote && (quote.weekly[0] > d90.max_weekly_minor || total > d90.cap_minor) && (
            <ErrorText>{total > d90.cap_minor
              ? t('3-month orders for this client are up to {cap}.', { cap: formatKsh(d90.cap_minor) })
              : t('Weekly payment is above the {weekly} she has paid on time. Lower the stock to about {fit}.', { weekly: formatKsh(d90.max_weekly_minor), fit: formatKsh(duka90Fit(d90.max_weekly_minor)) })}</ErrorText>
          )}
          <Field label={found.express.route === 'business' ? t('Personal guarantor: full name') : t('Chama guarantor: full name')} value={gName} onChangeText={setGName} />
          <Field label={found.express.route === 'business' ? t('Personal guarantor: phone') : t('Chama guarantor: phone')} value={gPhone} onChangeText={setGPhone} keyboardType="phone-pad" />
          {quote && (
            <View style={{ gap: 2, backgroundColor: colors.greenSoft, padding: 12, borderRadius: 12 }}>
              <Row label={t('Stock')} value={formatKsh(total)} />
              <Row label={t('Deposit now (15%)')} value={formatKsh(quote.deposit)} />
              <Row label={t('Pesara’s markup')} value={formatKsh(quote.markup)} />
              <Row label={t('Price to pay weekly')} value={formatKsh(quote.price)} strong />
              <Row label={t('{n} weekly payments', { n: quote.weeks })} value={formatKsh(quote.weekly[0])} strong />
              {!!found.express.registration_due_minor && <Row label={t('Registration (first order only)')} value={formatKsh(found.express.registration_due_minor)} />}
              <Body muted>{found.express.registration_due_minor
                ? t('Deposit, fee and KSh 600 registration in one M-Pesa.')
                : t('Plus the processing fee, paid with the deposit.')}</Body>
              {total > found.express.limit_minor && <ErrorText>{t('Above the member’s limit of {amount}.', { amount: formatKsh(found.express.limit_minor) })}</ErrorText>}
            </View>
          )}
          {error && <ErrorText>{error}</ErrorText>}
          <Button label={t('Place order')} variant="accent" onPress={placeOrder} loading={busy} disabled={!quote || total > found.express.limit_minor} />
        </Card>
      )}

      {o && (
        <Card>
          <Heading>{t('Order {ref}', { ref: o.ref })}</Heading>
          <Body muted>{o.supplier_name}</Body>
          <Row label={t('Stock')} value={formatKsh(o.cost_minor)} />
          <Row label={t('Deposit')} value={formatKsh(o.deposit_minor)} />
          {o.processing_fee_minor != null && <Row label={t('Processing fee')} value={formatKsh(o.processing_fee_minor)} />}
          <Row label={t('Price')} value={formatKsh(o.sale_price_minor)} strong />
          <Row label={t('{n} weekly payments of about', { n: o.instalment_count })} value={formatKsh(weekly)} />

          {o.status === 'offered' && (
            <>
              <Body>{t('Read the terms to the member. If they agree to buy this stock for {price}, record it. They also got the terms by SMS.', { price: formatKsh(o.sale_price_minor) })}</Body>
              {o.express
                ? <Button label={t('Member agrees')} variant="accent" onPress={() => accept(o.id)} loading={busy} />
                : <Body muted>{t('This order was made in the member app. The member accepts it there.')}</Body>}
            </>
          )}

          {o.status === 'accepted' && <ContractsCard requestId={o.id} staff />}
          {o.status === 'accepted' && o.upfront && o.upfront.status === 'due' && !o.upfront.checking && (
            <>
              <Body>{t('Member pays {amount} upfront to {to}. Enter the M-Pesa code.', { amount: formatKsh(o.upfront.amount_minor), to: PAY_TO })}</Body>
              <Field label={t('M-Pesa code')} value={code} onChangeText={setCode} autoCapitalize="characters" placeholder={t('e.g. UKU754JAHB')} maxLength={12} />
              <Button label={t('Send for checking')} variant="accent" onPress={() => sendPayment(o, true)} loading={busy} />
            </>
          )}
          {o.status === 'accepted' && o.upfront?.checking && <Pill label={t('Upfront payment waiting for finance to confirm in KCB')} tone="warn" />}
          {o.status === 'accepted' && (o.upfront?.status === 'paid' || o.upfront?.status === 'waived') && (
            <Pill label={t('Upfront confirmed. Finance is paying the wholesaler')} tone="good" />
          )}

          {(o.status === 'supplier_paid' || o.status === 'delivered') && (
            <>
              <Row label={t('Paid so far')} value={formatKsh(o.paid_minor)} />
              <Row label={t('Still owed')} value={formatKsh(o.sale_price_minor - o.paid_minor)} strong />
              {o.next_due && <Body>{t('Next: {amount} due {date}, to {to}.', { amount: formatKsh(o.next_due.amount_minor), date: formatDate(o.next_due.due_date), to: PAY_TO })}</Body>}
              <Field label={t('Weekly payment: M-Pesa code')} value={code} onChangeText={setCode} autoCapitalize="characters" placeholder={t('e.g. UKU754JAHB')} maxLength={12} />
              <Field label={t('Amount (KSh)')} value={amount} onChangeText={setAmount} keyboardType="number-pad"
                placeholder={o.next_due ? String(o.next_due.amount_minor / 100) : ''} />
              <Button label={t('Send for checking')} variant="accent" onPress={() => sendPayment(o, false)} loading={busy} />
            </>
          )}
          {error && <ErrorText>{error}</ErrorText>}
        </Card>
      )}
      {found && sv && refundable > 0 && (
        <Card>
          <Heading>{t('Refund old savings')}</Heading>
          <Body muted>{t('{amount} of old savings goes back to her M-Pesa.', { amount: formatKsh(refundable) })}</Body>
          <Button label={t('Ask finance to refund {amount}', { amount: formatKsh(refundable) })} variant="ghost" onPress={() => requestRefund(refundable)} loading={busy} />
        </Card>
      )}
      {error && !found && <ErrorText>{error}</ErrorText>}
      {found && !o && found.express.hold && error && <ErrorText>{error}</ErrorText>}
      <Text style={{ color: colors.muted, fontSize: 12 }}>{t('Confirmed payments show on the member’s passbook.')}</Text>
    </ScrollScreen>
  );
}
