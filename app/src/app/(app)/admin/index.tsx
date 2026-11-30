import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Pill, ScrollScreen, Segmented } from '@/components/ui';
import { formatDate, formatKsh } from '@/lib/money';
import { formatKenyanPhone, normalizeKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { STATUS_LABEL, type StockRequest, type StockStatus } from '@/lib/types';
import { colors } from '@/theme';

type Member = { id: string; phone: string; full_name: string | null; submitted_at: string | null };
type Tab = 'members' | 'stock';

const STOCK_QUEUE: StockStatus[] = ['requested', 'offered', 'accepted', 'supplier_paid', 'delivered'];

export default function Admin() {
  const [tab, setTab] = useState<Tab>('members');
  const [members, setMembers] = useState<Member[]>([]);
  const [orders, setOrders] = useState<(StockRequest & { profiles: { full_name: string | null } | null })[]>([]);
  const [waitlist, setWaitlist] = useState<number | null>(null);
  const [find, setFind] = useState('');
  const [findError, setFindError] = useState<string | null>(null);

  const [officer, setOfficer] = useState('');
  const [officerMsg, setOfficerMsg] = useState<string | null>(null);
  const [officerError, setOfficerError] = useState<string | null>(null);

  async function addOfficer() {
    setOfficerError(null);
    setOfficerMsg(null);
    const p = normalizeKenyanPhone(officer);
    if (!p) return setOfficerError('Enter a Kenyan mobile number.');
    const { data, error } = await supabase.rpc('add_field_officer', { p_phone: p });
    if (error) return setOfficerError(error.message);
    setOfficer('');
    setOfficerMsg(data === 'switched_on'
      ? `${formatKenyanPhone(p)} is now a field officer. They see Register a member next time they open the app.`
      : `${formatKenyanPhone(p)} is approved. Their account opens as a field officer the first time they sign in.`);
  }

  async function findMember() {
    setFindError(null);
    const p = normalizeKenyanPhone(find);
    if (!p) return setFindError('Enter a Kenyan mobile number.');
    const { data } = await supabase.from('profiles').select('id').eq('phone', p).maybeSingle();
    if (!data) return setFindError('Nobody has signed up with that number yet. Ask them to open the app and sign in once.');
    router.push({ pathname: '/admin/member/[id]', params: { id: (data as { id: string }).id } });
  }

  useFocusEffect(useCallback(() => {
    supabase.from('profiles').select('id, phone, full_name, submitted_at').eq('status', 'under_review')
      .order('submitted_at').then(({ data }) => setMembers((data as Member[]) ?? []));
    supabase.from('stock_requests').select('*, profiles!stock_requests_member_id_fkey(full_name)').in('status', STOCK_QUEUE)
      .order('created_at').then(({ data }) => setOrders((data as never) ?? []));
    supabase.from('waitlist').select('id', { count: 'exact', head: true }).then(({ count }) => setWaitlist(count ?? 0));
  }, []));

  return (
    <ScrollScreen title="Admin">
      <Segmented<Tab>
        label=""
        options={[{ value: 'members', label: `Members to review (${members.length})` }, { value: 'stock', label: `Stock orders (${orders.length})` }]}
        value={tab}
        onChange={setTab}
      />
      {waitlist != null && <Body muted>{waitlist} people on the website waitlist.</Body>}
      <Card>
        <Field label="Add a field officer by phone" value={officer} onChangeText={setOfficer} keyboardType="phone-pad" placeholder="0712 345 678" />
        {officerError && <ErrorText>{officerError}</ErrorText>}
        {officerMsg && <Body>{officerMsg}</Body>}
        <Button label="Add field officer" variant="ghost" icon="person-add-outline" onPress={addOfficer} />
      </Card>
      <Card>
        <Field label="Find a member by phone" value={find} onChangeText={setFind} keyboardType="phone-pad" placeholder="0712 345 678" />
        {findError && <ErrorText>{findError}</ErrorText>}
        <Button label="Find" variant="ghost" icon="search" onPress={findMember} />
      </Card>

      {tab === 'members' && (
        <>
          {members.length === 0 && <Body muted>Nobody is waiting for review.</Body>}
          {members.map((m) => (
            <Pressable key={m.id} onPress={() => router.push({ pathname: '/admin/member/[id]', params: { id: m.id } })}>
              <Card>
                <Text style={{ fontWeight: '800', color: colors.ink }}>{m.full_name ?? 'No name'}</Text>
                <Body muted>{formatKenyanPhone(m.phone)} · submitted {formatDate(m.submitted_at)}</Body>
              </Card>
            </Pressable>
          ))}
        </>
      )}

      {tab === 'stock' && (
        <>
          {orders.length === 0 && <Body muted>No open stock orders.</Body>}
          {STOCK_QUEUE.map((s) => {
            const list = orders.filter((o) => o.status === s);
            if (!list.length) return null;
            return (
              <View key={s} style={{ gap: 12 }}>
                <Heading>{STATUS_LABEL[s]}</Heading>
                {list.map((o) => (
                  <Pressable key={o.id} onPress={() => router.push({ pathname: '/admin/stock/[id]', params: { id: o.id } })}>
                    <Card>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ fontWeight: '800', color: colors.ink }}>{o.profiles?.full_name ?? 'Member'}</Text>
                        <Text style={{ color: colors.muted }}>{o.ref}</Text>
                      </View>
                      <Body muted>{({ duka_stock: 'Duka Stock', asset: 'Asset Finance', qard: 'Qard Hassan' } as Record<string, string>)[o.product_code] ?? o.product_code} · {o.supplier_name} · {formatKsh(o.sale_price_minor ?? o.requested_total_minor)}</Body>
                      {s === 'requested' && <Pill label="Needs an offer" tone="warn" />}
                      {s === 'accepted' && <Pill label="Pay the supplier" tone="warn" />}
                    </Card>
                  </Pressable>
                ))}
              </View>
            );
          })}
        </>
      )}
    </ScrollScreen>
  );
}
