import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, IconCircle, Loading, Row, ScrollScreen, Segmented } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { formatKsh, shillingsToMinor } from '@/lib/money';
import { normalizeKenyanPhone } from '@/lib/phone';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { GUARANTOR_LABEL, PRODUCT_ICON, type FinancingProduct, type GuarantorRole } from '@/lib/types';
import { colors } from '@/theme';
import { useT } from '@/lib/i18n';
import { TopChips, TopTitle, TopSkeleton } from '@/components/top';

type Line = { name: string; qty: string; price: string };
const blank: Line = { name: '', qty: '1', price: '' };
const PURPOSES = ['Medical', 'School fees', 'Rent', 'Funeral', 'Other'] as const;
type GuarantorInput = { full_name: string; phone: string; relationship: string };
const GUARANTOR_HINT: Record<GuarantorRole, string> = {
  chama: 'Your chama stands behind this request. Give the chama name and the phone of its chair or treasurer.',
  treasurer: 'The treasurer of the chama you save with.',
  household: 'Someone you live with, e.g. your spouse, parent or adult child.',
};

export default function Apply() {
  const { product: code } = useLocalSearchParams<{ product: string }>();
  const { profile } = useAuth();
  const t = useT();
  // Staff are backed by salary-deduction consent, so they do not need product guarantors.
  const staff = ['admin', 'operations', 'officer'].includes(profile?.role ?? '');
  const [product, setProduct] = useState<FinancingProduct | null>(null);
  const [supplierName, setSupplierName] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [supplierPayment, setSupplierPayment] = useState('');
  const [lines, setLines] = useState<Line[]>([{ ...blank }]);
  const [purpose, setPurpose] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [guarantors, setGuarantors] = useState<Partial<Record<GuarantorRole, GuarantorInput>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ownSales, setOwnSales] = useState<number | null>(null);
  const [sales, setSales] = useState('');

  useEffect(() => {
    if (!profile?.id) return;
    supabase.from('dukas').select('daily_sales_minor').eq('owner_id', profile.id).maybeSingle()
      .then(({ data }) => setOwnSales(data ? Number((data as { daily_sales_minor: number }).daily_sales_minor) : null));
  }, [profile?.id]);
  useEffect(() => {
    supabase.from('financing_products').select('*').eq('code', code).single().then(({ data }) => setProduct(data as FinancingProduct));
  }, [code]);

  if (!product) return <ScrollScreen title={t('Finance')} top={<TopSkeleton />}><Loading /></ScrollScreen>;
  const qard = product.structure === 'qard';
  const school = product.code === 'school_fees';

  const items = qard
    ? [{ name: purpose ?? '', qty: 1, unit_cost_minor: shillingsToMinor(amount) ?? 0 }]
    : lines.map((l) => ({
        name: l.name.trim(),
        qty: /^\d{1,5}$/.test(l.qty.trim()) ? Number(l.qty) : 0,
        unit_cost_minor: shillingsToMinor(l.price) ?? 0,
      }));
  const total = items.reduce((s, l) => s + l.qty * l.unit_cost_minor, 0);
  const inRange = total >= product.min_minor && total <= product.max_minor;

  const roles = staff ? [] : product.guarantor_roles ?? [];
  const g = (role: GuarantorRole) => guarantors[role] ?? { full_name: '', phone: '', relationship: '' };
  const setG = (role: GuarantorRole, patch: Partial<GuarantorInput>) => setGuarantors((all) => ({ ...all, [role]: { ...g(role), ...patch } }));

  const update = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function submit() {
    setError(null);
    if (qard && !purpose) return setError(t('Choose what the money is for.'));
    if (!qard) {
      if (items.some((l) => l.name.length < 2 || l.qty <= 0 || l.unit_cost_minor <= 0)) return setError(t('Each item needs a name, a quantity and a price.'));
      if (supplierName.trim().length < 2) return setError(t('Enter who you are buying from.'));
      if (supplierPayment.trim().length < 3) return setError(t('Enter how the seller is paid, e.g. Till 123456.'));
    }
    if (!inRange) return setError(t('{product} is for {min} to {max}.', { product: t(product!.name), min: formatKsh(product!.min_minor), max: formatKsh(product!.max_minor) }));
    const guarantorList = [];
    for (const role of roles) {
      const x = g(role);
      const phone = normalizeKenyanPhone(x.phone);
      if (x.full_name.trim().length < 3 || !phone) return setError(t('Add a full name and phone number for {who}.', { who: t(GUARANTOR_LABEL[role]).toLowerCase() }));
      guarantorList.push({ role, full_name: x.full_name.trim(), phone, relationship: x.relationship.trim() || null });
    }
    const needSales = !staff && !qard && !school && ownSales === 0;
    const daily = needSales ? shillingsToMinor(sales) : null;
    if (needSales && (!daily || daily < 10000)) return setError(t('Enter what you sell on a normal day, in shillings.'));
    setBusy(true);
    if (daily) {
      const { error: se } = await supabase.rpc('set_daily_sales', { p_member: profile!.id, p_daily_minor: daily });
      if (se) { setBusy(false); return setError(friendlyError(se)); }
    }
    const { data, error: e } = await supabase.rpc('create_financing_request', {
      p_product: product!.code,
      p_supplier_name: supplierName,
      p_supplier_phone: supplierPhone,
      p_supplier_payment: supplierPayment,
      p_items: items,
      p_guarantors: guarantorList,
      p_note: note,
    });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    router.replace({ pathname: '/finance/[id]', params: { id: data as string } });
  }

  return (
    <ScrollScreen title={t(product.name)} top={<View style={{ gap: 14 }}>
      <TopTitle icon={(PRODUCT_ICON[product.code] ?? 'wallet') as never} title={t(product.tagline)} />
      <TopChips items={[
        { icon: 'cash-outline', label: `${formatKsh(product.min_minor)} – ${formatKsh(product.max_minor)}` },
        { icon: qard ? 'phone-portrait-outline' : 'storefront-outline', label: qard ? t('To your M-Pesa') : school ? t('Paid to the school') : t('Paid to the seller') },
        { icon: 'pricetag-outline', label: qard ? t('No interest') : t('Fixed price') },
      ]} />
    </View>}>

      {qard ? (
        <>
          <Segmented label={t('What is it for?')} options={PURPOSES.map((p) => ({ value: p, label: t(p) }))} value={purpose} onChange={setPurpose} />
          <Field label={t('How much do you need? (KSh)')} value={amount} onChangeText={setAmount} keyboardType="number-pad" placeholder={t('e.g. 5000')}
            hint={t('{min} to {max}. Sent to your own M-Pesa.', { min: formatKsh(product.min_minor), max: formatKsh(product.max_minor) })} />
        </>
      ) : (
        <>
          <Heading>{t('What do you need?')}</Heading>
          {lines.map((l, i) => (
            <Card key={i}>
              <Field label={lines.length > 1 ? t('Item {n}', { n: i + 1 }) : t('Item')} value={l.name} onChangeText={(v) => update(i, { name: v })}
                placeholder={product.code === 'asset' ? t('e.g. Display fridge 300L') : product.code === 'school_fees' ? t('e.g. Term 1 fees, Grade 5') : product.code === 'boda' ? t('e.g. Kiri EV Nomad, with registration, tracker and 2 years of cover') : t('e.g. Unga 2kg bale')} />
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <View style={{ flex: 1 }}><Field label={t('Quantity')} value={l.qty} onChangeText={(v) => update(i, { qty: v })} keyboardType="number-pad" /></View>
                <View style={{ flex: 1.4 }}><Field label={t('Price each (KSh)')} value={l.price} onChangeText={(v) => update(i, { price: v })} keyboardType="number-pad" /></View>
              </View>
              {lines.length > 1 && (
                <Pressable onPress={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                  <Text style={{ color: colors.danger, fontWeight: '700' }}>{t('Remove')}</Text>
                </Pressable>
              )}
            </Card>
          ))}
          {lines.length < 30 && <Button label={t('Add another item')} variant="ghost" icon="add" onPress={() => setLines((ls) => [...ls, { ...blank }])} />}

          <Heading>{school ? t('Which school?') : t('Who are you buying from?')}</Heading>
          <Field label={school ? t('School name') : t('Seller name')} value={supplierName} onChangeText={setSupplierName}
            placeholder={school ? t('e.g. Bamburi Junior Academy') : product.code === 'asset' ? t('e.g. Hotpoint, Moi Avenue') : product.code === 'boda' ? t('e.g. Kiri EV, Mombasa') : t('e.g. Bidco distributor, Kawangware')} />
          <Field label={school ? t('School paybill and the student’s admission number') : t('How we pay them')} value={supplierPayment} onChangeText={setSupplierPayment}
            placeholder={school ? 'Paybill 222222 acc ADM 1234' : 'Till 123456 or Paybill 222222 acc 45'}
            hint={school ? t('Pesara pays the school directly. No cash comes to you.') : t('Pesara pays the seller directly. No cash comes to you.')} />
          <Field label={t('Seller phone (optional)')} value={supplierPhone} onChangeText={setSupplierPhone} keyboardType="phone-pad" />
        </>
      )}

      {roles.length > 0 && <Heading>{roles.length > 1 ? t('Your guarantors') : t('Your guarantor')}</Heading>}
      {roles.map((role) => (
        <Card key={role}>
          <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 16 }}>{t(GUARANTOR_LABEL[role])}</Text>
          <Body muted>{t(GUARANTOR_HINT[role])}</Body>
          <Field label={role === 'chama' ? t('Chama name') : t('Full name')} value={g(role).full_name} onChangeText={(v) => setG(role, { full_name: v })} />
          <Field label={role === 'chama' ? t('Chair or treasurer phone') : t('Phone number')} value={g(role).phone}
            onChangeText={(v) => setG(role, { phone: v })} keyboardType="phone-pad" placeholder="0712 345 678" />
          {role === 'household' && (
            <Field label={t('How are they related to you?')} value={g(role).relationship} onChangeText={(v) => setG(role, { relationship: v })} placeholder={t('e.g. Wife')} />
          )}
        </Card>
      ))}

      {!staff && !qard && !school && ownSales === 0 && (
        <Field label={t('Your sales a day (KSh)')} value={sales} onChangeText={setSales} keyboardType="number-pad" placeholder="3,000"
          hint={t('What you sell on a normal day. A rough figure is fine.')} />
      )}
      <Field label={t('Anything else? (optional)')} value={note} onChangeText={setNote} multiline />

      <Card style={{ backgroundColor: inRange || total === 0 ? colors.card : colors.dangerSoft }}>
        <Row label={qard ? t('You are asking for') : t('Total cost')} value={formatKsh(total)} strong />
        <Body muted>
          {qard
            ? t('No interest. Pay back the same amount over 12 weeks. Needs 3 months of chama savings.')
            : t('You see the full price before anything is bought.')}
        </Body>
        {product.savings_multiple > 0 && (
          <Body muted>{t('You can get up to {n} times your chama savings.', { n: product.savings_multiple })}</Body>
        )}
      </Card>
      {error && <ErrorText>{error}</ErrorText>}
      <Button label={t('Send request')} variant="accent" onPress={submit} loading={busy} icon="paper-plane-outline" />
    </ScrollScreen>
  );
}
