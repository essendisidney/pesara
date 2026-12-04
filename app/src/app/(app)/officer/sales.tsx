// Clients whose shop has no sales a day yet. The weekly limit (30% of a week's sales) needs it.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { TopTitle } from '@/components/top';
import { Body, Button, Card, Empty, ErrorText, Field, Loading, ScrollScreen } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { shillingsToMinor } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Client = { member_id: string; phone: string; name: string | null; duka: string; town: string; daily_sales_minor: number; no_shop?: boolean };

export default function SalesADay() {
  const t = useT();
  const [rows, setRows] = useState<Client[] | null>(null);
  const [val, setVal] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => supabase.rpc('my_client_locations').then(({ data }) =>
    setRows(((data as Client[] | null) ?? []).filter((c) => !c.no_shop && !Number(c.daily_sales_minor)))), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function save(c: Client) {
    setError(null);
    const m = shillingsToMinor(val[c.member_id] ?? '');
    if (!m || m < 10000) return setError(t('Enter what they sell on a normal day, in shillings.'));
    setBusy(c.member_id);
    const { error: e } = await supabase.rpc('set_daily_sales', { p_member: c.member_id, p_daily_minor: m });
    setBusy(null);
    if (e) return setError(friendlyError(e));
    load();
  }

  return (
    <ScrollScreen title={t('Sales a day')} onRefresh={load} top={
      <TopTitle icon="storefront-outline" title={rows ? (rows.length === 1 ? t('1 client to ask') : t('{n} clients to ask', { n: rows.length })) : t('Sales a day')}
        sub={t('Ask what they sell on a normal day. Their next order needs it.')} />
    }>
      {error && <ErrorText>{error}</ErrorText>}
      {!rows ? <Loading /> : rows.length === 0 ? <Empty icon="checkmark-done-outline" title={t('All done')} body={t('Every client has their sales a day.')} /> : rows.map((c) => (
        <Card key={c.member_id}>
          <View>
            <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 16 }}>{c.name ?? formatKenyanPhone(c.phone)}</Text>
            <Body muted>{`${c.duka} · ${c.town}`}</Body>
          </View>
          <Field label={t('Sales a day (KSh)')} value={val[c.member_id] ?? ''} onChangeText={(v) => setVal({ ...val, [c.member_id]: v })} keyboardType="numeric" placeholder="3,000" />
          <Button label={t('Save')} variant="accent" loading={busy === c.member_id} onPress={() => save(c)} />
        </Card>
      ))}
    </ScrollScreen>
  );
}
