import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Row, ScrollScreen } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { formatKsh, shillingsToMinor } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Line = { name: string; qty: string; price: string };
const blank: Line = { name: '', qty: '', price: '' };

export default function NewStockRequest() {
  const [supplierName, setSupplierName] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [supplierPayment, setSupplierPayment] = useState('');
  const [lines, setLines] = useState<Line[]>([{ ...blank }]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const parsed = lines.map((l) => ({
    name: l.name.trim(),
    qty: /^\d{1,5}$/.test(l.qty.trim()) ? Number(l.qty) : 0,
    unit_cost_minor: shillingsToMinor(l.price) ?? 0,
  }));
  const total = parsed.reduce((s, l) => s + l.qty * l.unit_cost_minor, 0);

  function update(i: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  async function submit() {
    setError(null);
    if (supplierName.trim().length < 2) return setError('Enter the supplier name.');
    if (supplierPayment.trim().length < 3) return setError('Enter how the supplier is paid.');
    if (parsed.some((l) => l.name.length < 2 || l.qty <= 0 || l.unit_cost_minor <= 0)) {
      return setError('Each item needs a name, a quantity and a price per unit.');
    }
    setBusy(true);
    const { data, error: e } = await supabase.rpc('create_stock_request', {
      p_supplier_name: supplierName,
      p_supplier_phone: supplierPhone,
      p_supplier_payment: supplierPayment,
      p_items: parsed,
      p_note: note,
    });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    router.replace({ pathname: '/stock/[id]', params: { id: data as string } });
  }

  return (
    <ScrollScreen title="Request stock">
      <Body muted>We pay your supplier directly. You will get an offer with the full price and payment plan before anything is bought.</Body>
      <Heading>Supplier</Heading>
      <Field label="Supplier name" value={supplierName} onChangeText={setSupplierName} placeholder="e.g. Bidco distributor, Kawangware" />
      <Field label="Supplier phone (optional)" value={supplierPhone} onChangeText={setSupplierPhone} keyboardType="phone-pad" />
      <Field label="How the supplier is paid" value={supplierPayment} onChangeText={setSupplierPayment} placeholder="Till 123456, or Paybill 222222 account 45" />

      <Heading>Items</Heading>
      {lines.map((l, i) => (
        <Card key={i}>
          <Field label={`Item ${i + 1}`} value={l.name} onChangeText={(v) => update(i, { name: v })} placeholder="e.g. Unga 2kg bale" />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Field label="Quantity" value={l.qty} onChangeText={(v) => update(i, { qty: v })} keyboardType="number-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Price each (KSh)" value={l.price} onChangeText={(v) => update(i, { price: v })} keyboardType="number-pad" />
            </View>
          </View>
          {lines.length > 1 && (
            <Pressable onPress={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
              <Text style={{ color: colors.danger, fontWeight: '600' }}>Remove item</Text>
            </Pressable>
          )}
        </Card>
      ))}
      {lines.length < 30 && <Button label="Add another item" variant="ghost" onPress={() => setLines((ls) => [...ls, { ...blank }])} />}

      <Card>
        <Row label="Stock total" value={formatKsh(total)} strong />
        <Body muted>Orders from KSh 1,000 to KSh 200,000.</Body>
      </Card>
      <Field label="Anything we should know? (optional)" value={note} onChangeText={setNote} multiline />
      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Send request" onPress={submit} loading={busy} />
    </ScrollScreen>
  );
}
