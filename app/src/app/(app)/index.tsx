import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Body, Button, Card, Heading, Mark, Pill, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { formatDate, formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { OPEN_STATUSES, STATUS_LABEL, type StockRequest } from '@/lib/types';
import { colors, space } from '@/theme';

export default function Home() {
  const { session, profile, refreshProfile, signOut } = useAuth();
  const [orders, setOrders] = useState<StockRequest[]>([]);
  const [reviewNote, setReviewNote] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!session) return;
    await refreshProfile();
    const [{ data: o }, { data: r }] = await Promise.all([
      supabase.from('stock_requests').select('*').eq('member_id', session.user.id).order('created_at', { ascending: false }),
      supabase.from('member_reviews').select('decision, note').eq('member_id', session.user.id)
        .order('created_at', { ascending: false }).limit(1),
    ]);
    setOrders((o as StockRequest[]) ?? []);
    const last = r?.[0] as { decision: string; note: string | null } | undefined;
    setReviewNote(last && last.decision !== 'approve' ? last.note : null);
  }, [session, refreshProfile]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const firstName = profile?.full_name?.split(' ')[0];
  const hasOpenOrder = orders.some((o) => OPEN_STATUSES.includes(o.status));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView
        contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 64 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Mark size={44} />
          <Pressable onPress={signOut} hitSlop={12}>
            <Text style={{ color: colors.green, fontWeight: '600' }}>Sign out</Text>
          </Pressable>
        </View>
        <Title>{firstName ? `Habari, ${firstName}` : 'Habari'}</Title>
        {profile && <Body muted>{formatKenyanPhone(profile.phone)}</Body>}

        {profile?.role === 'admin' && (
          <Card>
            <Body>You are an admin.</Body>
            <Button label="Open admin" onPress={() => router.push('/admin')} />
          </Card>
        )}

        {profile?.status === 'pending_kyc' && (
          <Card>
            <Body>Finish setting up your account to start using Pesara. It takes about 5 minutes and you will need your national ID.</Body>
            {reviewNote && (
              <View style={{ backgroundColor: '#FFF0CC', borderRadius: 10, padding: 12 }}>
                <Text style={{ fontWeight: '700', color: colors.ink }}>Message from Pesara</Text>
                <Text style={{ color: colors.ink }}>{reviewNote}</Text>
              </View>
            )}
            <Button label="Finish setting up" onPress={() => router.push('/onboarding')} />
          </Card>
        )}
        {profile?.status === 'under_review' && (
          <Card>
            <Pill label="Under review" tone="warn" />
            <Body>Thanks. We are checking your details and will let you know once you are approved. This usually takes one working day.</Body>
          </Card>
        )}
        {profile?.status === 'rejected' && (
          <Card>
            <Pill label="Not approved" tone="bad" />
            <Body>We could not approve your account{reviewNote ? `: ${reviewNote}` : '.'}</Body>
          </Card>
        )}
        {profile?.status === 'suspended' && (
          <Card>
            <Pill label="On hold" tone="bad" />
            <Body>Your account is on hold. Please contact Pesara.</Body>
          </Card>
        )}

        {profile?.status === 'active' && (
          <>
            <Heading>Stock for your duka</Heading>
            {!hasOpenOrder && (
              <Card>
                <Body>Tell us what stock you need. We buy it from your supplier and you pay in instalments, at a price agreed before you say yes.</Body>
                <Button label="Request stock" onPress={() => router.push('/stock/new')} />
              </Card>
            )}
            {orders.map((o) => (
              <Pressable key={o.id} onPress={() => router.push({ pathname: '/stock/[id]', params: { id: o.id } })}>
                <Card>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ fontWeight: '800', color: colors.ink }}>{o.supplier_name}</Text>
                    <Text style={{ color: colors.muted }}>{formatDate(o.created_at)}</Text>
                  </View>
                  <Pill label={STATUS_LABEL[o.status]} tone={o.status === 'offered' ? 'warn' : o.status === 'completed' ? 'good' : 'neutral'} />
                  <Body>
                    {o.sale_price_minor
                      ? `${formatKsh(o.paid_minor)} paid of ${formatKsh(o.sale_price_minor)}`
                      : `Requested ${formatKsh(o.requested_total_minor)}`}
                  </Body>
                </Card>
              </Pressable>
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
