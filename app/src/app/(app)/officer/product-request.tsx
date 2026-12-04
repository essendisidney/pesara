import { useState } from 'react';
import { View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Row, ScrollScreen, Segmented } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { formatKsh, shillingsToMinor } from '@/lib/money';
import { formatKenyanPhone, normalizeKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { TopChips, TopFigure, TopTitle } from '@/components/top';

type Product = 'asset' | 'boda' | 'school_fees';
type Found = { member_id: string; full_name: string | null; phone: string; status: string; is_self: boolean;
  chama: { chama_name: string; treasurer_name: string; treasurer_phone: string } | null;
  duka: { daily_sales_minor?: number } | null };
type Item = { name: string; qty: string; price: string };
const EMPTY: Item = { name: '', qty: '1', price: '' };

// Officers send Asset Finance, Boda Finance and School Fees requests for a client. Finance makes the offer;
// the database checks who qualifies and for how much (plan rules).
export default function ProductRequest() {
  const t = useT();
  const [phone, setPhone] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [product, setProduct] = useState<Product>('asset');
  const [items, setItems] = useState<Item[]>([{ ...EMPTY }]);
  const [seller, setSeller] = useState('');
  const [pay, setPay] = useState('');
  const [gName, setGName] = useState('');
  const [gPhone, setGPhone] = useState('');
  const [note, setNote] = useState('');
  const [income, setIncome] = useState('');
  const [sales, setSales] = useState('');
  const [proof, setProof] = useState<'payslip' | 'mpesa_statement' | 'till'>('payslip');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const school = product === 'school_fees';
  const lineTotal = (x: Item) => (shillingsToMinor(x.price || '0') ?? 0) * (/^\d{1,4}$/.test(x.qty) ? Number(x.qty) : 0);
  const total = items.reduce((s, x) => s + lineTotal(x), 0);
  const setItem = (i: number, patch: Partial<Item>) => setItems((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function find() {
    setError(null); setDone(null);
    const n = normalizeKenyanPhone(phone);
    if (!n) return setError(t('Enter the member’s phone number, e.g. 0712 345 678.'));
    setBusy(true);
    const { data, error: e } = await supabase.rpc('officer_find_member', { p_phone: n });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    const f = data as Found | null;
    if (!f) return setError(t('No member with that number. Register them first.'));
    setFound(f);
    setGName(f.chama?.treasurer_name ?? ''); setGPhone(f.chama ? formatKenyanPhone(f.chama.treasurer_phone) : '');
  }

  async function send() {
    if (!found) return;
    setError(null);
    const list = items.filter((x) => x.name.trim() || x.price.trim());
    if (list.length === 0 || list.some((x) => x.name.trim().length < 2 || lineTotal(x) <= 0)) {
      return setError(t('Each item needs a name, a quantity and a price.'));
    }
    const gp = normalizeKenyanPhone(gPhone);
    if (gName.trim().length < 3 || !gp) return setError(t('Add the chama guarantor’s full name and phone number.'));
    const needSales = !school && !!found.duka && !Number(found.duka.daily_sales_minor);
    const daily = needSales ? shillingsToMinor(sales) : null;
    if (needSales && (!daily || daily < 10000)) return setError(t('Enter what they sell on a normal day, in shillings.'));
    const incomeMinor = school && income.trim() ? shillingsToMinor(income) : null;
    if (school && income.trim() && !incomeMinor) return setError(t('Enter the monthly income in shillings.'));
    setBusy(true);
    if (daily) {
      const { error: se } = await supabase.rpc('set_daily_sales', { p_member: found.member_id, p_daily_minor: daily });
      if (se) { setBusy(false); return setError(friendlyError(se)); }
    }
    if (incomeMinor) {
      // A parent with no shop: the income check decides how much they can carry each week.
      const { error: ie } = await supabase.rpc('record_business_check', { p_member: found.member_id, p_monthly_takings_minor: incomeMinor,
        p_evidence: proof, p_note: null, p_guarantor_name: gName.trim(), p_guarantor_phone: gp, p_relationship: 'Chama guarantor' });
      if (ie) { setBusy(false); return setError(friendlyError(ie)); }
    }
    const { error: e } = await supabase.rpc('officer_request_for_member', {
      p_member: found.member_id, p_product: product, p_supplier_name: seller, p_supplier_payment: pay,
      p_items: list.map((x) => ({ name: x.name.trim(), qty: Number(x.qty), unit_cost_minor: shillingsToMinor(x.price) })),
      p_guarantors: [{ role: 'chama', full_name: gName.trim(), phone: gp }], p_note: note,
    });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setDone(t('Sent to finance. The offer comes by SMS.'));
    setItems([{ ...EMPTY }]); setSeller(''); setPay(''); setNote('');
  }

  return (
    <ScrollScreen title={t('Asset, boda or school fees')} top={<View style={{ gap: 14 }}>
      <TopTitle icon={found ? 'person-outline' : 'cube-outline'} title={found ? found.full_name ?? formatKenyanPhone(found.phone) : t('Bigger orders')}
        sub={t('Finance checks the client and sends the offer.')} />
      {found && total > 0 ? <TopFigure label={t('Total')} value={formatKsh(total)} /> : (
        <TopChips items={[{ icon: 'tv-outline', label: t('Asset') }, { icon: 'bicycle-outline', label: t('Boda') }, { icon: 'school-outline', label: t('School fees') }]} />
      )}
    </View>}>
      <Card>
        <Field label={t('Member’s phone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0712 345 678" />
        <Button label={t('Find member')} onPress={find} loading={busy && !found} />
      </Card>

      {found && (
        <Card>
          <Segmented<Product> label={t('What do they need?')} value={product} onChange={setProduct}
            options={[{ value: 'asset', label: t('Asset') }, { value: 'boda', label: t('Boda') }, { value: 'school_fees', label: t('School fees') }]} />
          <Heading>{school ? t('Fees to pay') : t('What to buy')}</Heading>
          {items.map((x, i) => (
            <View key={i} style={{ gap: 8, paddingTop: i ? 10 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
              <Field label={t('Item {n}', { n: i + 1 })} value={x.name} onChangeText={(v) => setItem(i, { name: v })}
                placeholder={product === 'boda' ? t('e.g. Kiri EV Nomad, with registration, tracker and 2 years of cover')
                  : school ? t('e.g. Term 1 fees, Grade 5') : t('e.g. Display fridge 300L')} />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}><Field label={t('Quantity')} value={x.qty} onChangeText={(v) => setItem(i, { qty: v })} keyboardType="number-pad" /></View>
                <View style={{ flex: 2 }}><Field label={t('Price each (KSh)')} value={x.price} onChangeText={(v) => setItem(i, { price: v })} keyboardType="number-pad" /></View>
              </View>
              {items.length > 1 && <Button label={t('Remove item')} variant="ghost" onPress={() => setItems((all) => all.filter((_, j) => j !== i))} />}
            </View>
          ))}
          <Button label={t('Add item')} variant="ghost" icon="add" onPress={() => setItems((all) => [...all, { ...EMPTY }])} />
          {total > 0 && <Row label={t('Total')} value={formatKsh(total)} strong />}
          <Field label={school ? t('School name') : t('Dealer')} value={seller} onChangeText={setSeller}
            placeholder={school ? t('e.g. Bamburi Junior Academy') : product === 'boda' ? t('e.g. Kiri EV, Mombasa') : t('e.g. Hotpoint, Moi Avenue')} />
          <Field label={school ? t('School paybill and the student’s admission number') : t('How Pesara pays them')} value={pay} onChangeText={setPay}
            placeholder={school ? 'Paybill 222222 acc ADM 1234' : t('Till 123456, or Paybill and account, or phone')} />
          {!school && found.duka && !Number(found.duka.daily_sales_minor) && (
            <Field label={t('Sales a day (KSh)')} value={sales} onChangeText={setSales} keyboardType="numeric" placeholder="3,000" hint={t('What they sell on a normal day. A rough figure is fine.')} />
          )}
          {school && (
            <>
              <Field label={t('Parent’s monthly income (KSh)')} value={income} onChangeText={setIncome} keyboardType="number-pad"
                hint={t('Needed if the parent has no shop. Weekly payments stay within 30% of a week’s income.')} />
              {income.trim() !== '' && (
                <Segmented<'payslip' | 'mpesa_statement' | 'till'> label={t('How you checked')} value={proof} onChange={setProof}
                  options={[{ value: 'payslip', label: t('Payslip') }, { value: 'mpesa_statement', label: t('M-Pesa statement') }, { value: 'till', label: t('Till takings') }]} />
              )}
            </>
          )}
          <Field label={t('Chama guarantor: full name')} value={gName} onChangeText={setGName} />
          <Field label={t('Chama guarantor: phone')} value={gPhone} onChangeText={setGPhone} keyboardType="phone-pad" />
          <Field label={t('Note for finance (optional)')} value={note} onChangeText={setNote} />
          <Body muted>{product === 'boda'
            ? t('Get the dealer’s quote for the full 24-month package.')
            : school ? t('Keep a photo of the fee structure for finance.')
            : t('For members with 2 Duka Stock orders paid on time.')}</Body>
          {error && <ErrorText>{error}</ErrorText>}
          {done && <Body>{done}</Body>}
          <Button label={t('Send to finance')} variant="accent" onPress={send} loading={busy} disabled={total <= 0} />
        </Card>
      )}
      {!found && error && <ErrorText>{error}</ErrorText>}
    </ScrollScreen>
  );
}
