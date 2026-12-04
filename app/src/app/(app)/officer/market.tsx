import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Button, Card, Empty, ErrorText, Field, Heading, Loading, Row, ScrollScreen, Segmented } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { formatDate, formatKsh, shillingsToMinor } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { shortKsh, TopStats, TopTitle, TopSkeleton } from '@/components/top';

type Listed = { id: string; name: string; phone: string | null; market: string | null; town: string | null; pays_via: string | null; note: string | null; orders: number; paid_minor: number; last_at: string | null };
type Unlisted = { name: string; pays_via: string | null; orders: number; paid_minor: number; last_at: string | null };
type Price = { item: string; unit: string; avg_minor: number; low_minor: number; high_minor: number; n: number; last_at: string; low_where: string | null };
const BLANK = { id: null as string | null, name: '', phone: '', market: '', town: '', pays_via: '', note: '' };

// Wholesalers Pesara pays (and how much has gone through each), and the market prices officers see.
export default function Market() {
  const t = useT();
  const [tab, setTab] = useState<'wholesalers' | 'prices'>('wholesalers');
  const [list, setList] = useState<{ listed: Listed[]; unlisted: Unlisted[] } | null>(null);
  const [prices, setPrices] = useState<Price[] | null>(null);
  const [form, setForm] = useState<typeof BLANK | null>(null);
  const [search, setSearch] = useState('');
  const [p, setP] = useState({ item: '', unit: '', price: '', where: '', town: '' });
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [{ data: w }, { data: pr }] = await Promise.all([supabase.rpc('wholesaler_list'), supabase.rpc('price_board', { p_search: search || null })]);
    setList((w as { listed: Listed[]; unlisted: Unlisted[] }) ?? { listed: [], unlisted: [] });
    setPrices((pr as Price[]) ?? []);
  }, [search]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function saveWholesaler() {
    if (!form) return;
    setError(null); setBusy(true);
    const { error: e } = await supabase.rpc('save_wholesaler', { p_id: form.id, p_name: form.name, p_phone: form.phone || null, p_market: form.market, p_town: form.town, p_pays_via: form.pays_via, p_note: form.note, p_active: true });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setForm(null); load();
  }
  async function logPrice() {
    setError(null); setMsg(null);
    const minor = shillingsToMinor(p.price || '0') ?? 0;
    if (minor <= 0) return setError(t('Enter the price in shillings.'));
    setBusy(true);
    const { error: e } = await supabase.rpc('log_price', { p_item: p.item, p_unit: p.unit, p_price_minor: minor, p_wholesaler: p.where, p_town: p.town });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setMsg(t('Saved. Thank you.')); setP({ ...p, item: '', price: '' }); load();
  }

  if (!list || !prices) return <ScrollScreen title={t('Wholesalers and prices')} top={<TopSkeleton />}><Loading /></ScrollScreen>;
  return (
    <ScrollScreen title={t('Wholesalers and prices')} onRefresh={load} top={<View style={{ gap: 14 }}>
      <TopTitle icon="storefront-outline" title={t('Where our clients buy')} sub={t('Pesara pays wholesalers directly. Log the prices you see.')} />
      <TopStats items={[
        { label: t('Wholesalers'), value: String(list.listed.length + list.unlisted.length) },
        { label: t('Paid to them'), value: shortKsh([...list.listed, ...list.unlisted].reduce((a, w) => a + w.paid_minor, 0)), lime: true },
        { label: t('Items priced'), value: String(prices.length) },
      ]} />
    </View>}>
      <Segmented<'wholesalers' | 'prices'> label="" value={tab} onChange={(v) => { setTab(v); setError(null); setMsg(null); }}
        options={[{ value: 'wholesalers', label: t('Wholesalers') }, { value: 'prices', label: t('Market prices') }]} />

      {tab === 'wholesalers' && (
        <>
          {form ? (
            <Card>
              <Heading>{form.id ? t('Edit wholesaler') : t('Add a wholesaler')}</Heading>
              <Field label={t('Name')} value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} placeholder="Kongowea Traders" />
              <Field label={t('How Pesara pays them (till, paybill or phone)')} value={form.pays_via} onChangeText={(v) => setForm({ ...form, pays_via: v })} placeholder="Till 123456" />
              <Field label={t('Phone (optional)')} value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} keyboardType="phone-pad" />
              <Field label={t('Market')} value={form.market} onChangeText={(v) => setForm({ ...form, market: v })} placeholder="Kongowea" />
              <Field label={t('Town')} value={form.town} onChangeText={(v) => setForm({ ...form, town: v })} placeholder="Mombasa" />
              <Field label={t('Note (discounts, best day to buy)')} value={form.note} onChangeText={(v) => setForm({ ...form, note: v })} />
              {error && <ErrorText>{error}</ErrorText>}
              <Button label={t('Save')} variant="accent" onPress={saveWholesaler} loading={busy} />
              <Button label={t('Cancel')} variant="ghost" onPress={() => setForm(null)} />
            </Card>
          ) : <Button label={t('Add a wholesaler')} icon="add" onPress={() => setForm({ ...BLANK })} />}

          {list.listed.length === 0 && list.unlisted.length === 0 && <Empty icon="storefront-outline" title={t('No wholesalers yet')} body={t('Wholesalers appear here once Pesara pays one for an order.')} />}
          {list.listed.map((w) => (
            <Card key={w.id}>
              <Pressable onPress={() => setForm({ id: w.id, name: w.name, phone: w.phone ? formatKenyanPhone(w.phone) : '', market: w.market ?? '', town: w.town ?? '', pays_via: w.pays_via ?? '', note: w.note ?? '' })} accessibilityRole="button">
                <Text style={{ fontWeight: '800', color: colors.ink }}>{w.name}</Text>
                <Body muted>{[w.market, w.town, w.pays_via].filter(Boolean).join(' · ')}</Body>
                <Row label={t('{n} orders paid', { n: w.orders })} value={formatKsh(w.paid_minor)} />
                {w.note && <Body>{w.note}</Body>}
              </Pressable>
            </Card>
          ))}
          {list.unlisted.length > 0 && (
            <>
              <Heading>{t('Paid on orders, not yet listed')}</Heading>
              {list.unlisted.map((u) => (
                <Card key={u.name}>
                  <Text style={{ fontWeight: '800', color: colors.ink }}>{u.name}</Text>
                  <Row label={t('{n} orders paid', { n: u.orders })} value={formatKsh(u.paid_minor)} />
                  {u.pays_via && <Body muted>{u.pays_via}</Body>}
                  <Button label={t('Add to the list')} variant="ghost" onPress={() => setForm({ ...BLANK, name: u.name, pays_via: u.pays_via ?? '' })} />
                </Card>
              ))}
            </>
          )}
        </>
      )}

      {tab === 'prices' && (
        <>
          <Card>
            <Heading>{t('Log a price you saw')}</Heading>
            <Field label={t('Item')} value={p.item} onChangeText={(v) => setP({ ...p, item: v })} placeholder={t('Sugar')} />
            <Field label={t('Unit')} value={p.unit} onChangeText={(v) => setP({ ...p, unit: v })} placeholder={t('50kg bag')} />
            <Field label={t('Price (KSh)')} value={p.price} onChangeText={(v) => setP({ ...p, price: v })} keyboardType="number-pad" placeholder="6,500" />
            <Field label={t('Wholesaler (optional)')} value={p.where} onChangeText={(v) => setP({ ...p, where: v })} />
            <Field label={t('Town')} value={p.town} onChangeText={(v) => setP({ ...p, town: v })} placeholder="Mombasa" />
            {error && <ErrorText>{error}</ErrorText>}
            {msg && <Text style={{ color: colors.good, fontWeight: '700' }}>{msg}</Text>}
            <Button label={t('Save price')} variant="accent" onPress={logPrice} loading={busy} />
          </Card>
          <Field label={t('Search an item')} value={search} onChangeText={setSearch} onSubmitEditing={load} placeholder={t('e.g. unga')} returnKeyType="search" />
          {prices.length === 0 && <Empty icon="pricetags-outline" title={t('No prices yet')} body={t('Log the prices you see. Everyone sees the cheapest.')} />}
          {prices.map((x) => (
            <Card key={`${x.item}|${x.unit}`}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '800', color: colors.ink }}>{`${x.item} · ${x.unit}`}</Text>
                <Text style={{ fontWeight: '800', color: colors.ink }}>{formatKsh(x.avg_minor)}</Text>
              </View>
              <Body muted>{t('Average of {n} sightings in 60 days · last {date}', { n: x.n, date: formatDate(x.last_at) })}</Body>
              <Row label={t('Cheapest seen')} value={`${formatKsh(x.low_minor)}${x.low_where ? ` · ${x.low_where}` : ''}`} />
              <Row label={t('Highest seen')} value={formatKsh(x.high_minor)} />
            </Card>
          ))}
        </>
      )}
    </ScrollScreen>
  );
}
