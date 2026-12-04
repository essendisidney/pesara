// Operations, Collections: late clients with a call button, and promises to pay that fall due today.
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import { Body, Card, Heading } from '@/components/ui';
import { formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Late = { request_id: string; ref: string; member_name: string | null; member_phone: string; officer_name: string | null; overdue_minor: number; days_late: number };
type Promise_ = { id: string; amount_minor: number | null; profiles: { full_name: string | null; phone: string } | null; stock_requests: { ref: string } | null };

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function CallRow({ name, sub, amount, phone, tone }: { name: string; sub: string; amount: string; phone: string; tone: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: '700', color: colors.ink, fontSize: 15 }}>{name}</Text>
        <Text style={{ color: tone, fontSize: 13 }}>{sub}</Text>
      </View>
      <Text style={{ fontWeight: '800', color: colors.ink }}>{amount}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Call ${name}`} onPress={() => Linking.openURL(`tel:+${phone}`)}
        style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="call-outline" size={20} color={colors.green} />
      </Pressable>
    </View>
  );
}

export function OpsCollections() {
  const [late, setLate] = useState<Late[] | null>(null);
  const [promises, setPromises] = useState<Promise_[]>([]);
  const load = useCallback(() => {
    supabase.rpc('repayment_watchlist').then(({ data }) =>
      setLate(((data as Late[] | null) ?? []).filter((x) => Number(x.overdue_minor) > 0).sort((a, b) => b.days_late - a.days_late)));
    supabase.from('payment_promises').select('id, amount_minor, profiles!payment_promises_member_id_fkey(full_name, phone), stock_requests(ref)')
      .eq('promised_for', iso(new Date())).then(({ data }) => setPromises((data as never) ?? []));
  }, []);
  useFocusEffect(load);

  return (
    <>
      <Heading>{`Late clients (${late?.length ?? 0})`}</Heading>
      <Card>
        {late && late.length === 0 && <Body muted>Nobody is late.</Body>}
        {(late ?? []).map((r) => (
          <CallRow key={r.request_id} name={r.member_name ?? r.member_phone} phone={r.member_phone} tone={colors.danger} amount={formatKsh(r.overdue_minor)}
            sub={`${r.days_late} day${r.days_late === 1 ? '' : 's'} late · ${r.ref}${r.officer_name ? ` · Officer ${r.officer_name}` : ''}`} />
        ))}
        {!!late?.length && (
          <Pressable onPress={() => router.push('/officer/repayments')} accessibilityRole="link">
            <Text style={{ color: colors.green, fontWeight: '700', paddingTop: 6 }}>See everyone due this week</Text>
          </Pressable>
        )}
      </Card>
      {promises.length > 0 && (
        <>
          <Heading>{`Promises due today (${promises.length})`}</Heading>
          <Card>
            {promises.map((p) => (
              <CallRow key={p.id} name={p.profiles?.full_name ?? p.profiles?.phone ?? 'Member'} phone={p.profiles?.phone ?? ''} tone={colors.warnText}
                amount={p.amount_minor ? formatKsh(p.amount_minor) : ''} sub={`Promised for today${p.stock_requests ? ` · ${p.stock_requests.ref}` : ''}`} />
            ))}
          </Card>
        </>
      )}
    </>
  );
}
