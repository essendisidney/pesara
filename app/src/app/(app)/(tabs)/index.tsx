import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BalanceCard } from '@/components/balance-card';
import { FeeCard } from '@/components/fee-card';
import { Avatar, Button, Card, Heading, IconCircle, ListItem, Pill, type IconName } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { isOpen, useFinancing } from '@/lib/financing';
import { formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { PRODUCT_ICON, STATUS_LABEL, type MemberFee } from '@/lib/types';
import { colors, space } from '@/theme';

function QuickAction({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.quick, pressed && { opacity: 0.7 }]} accessibilityRole="button">
      <IconCircle name={icon} size={52} />
      <Text style={styles.quickLabel}>{label}</Text>
    </Pressable>
  );
}

export default function Home() {
  const { session, profile, refreshProfile } = useAuth();
  const { products, requests, summary, reload } = useFinancing();
  const [reviewNote, setReviewNote] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [starter, setStarter] = useState<MemberFee | null>(null);
  const [maint, setMaint] = useState<MemberFee[]>([]);
  const [savings, setSavings] = useState(0);

  const load = useCallback(async () => {
    if (!session) return;
    await Promise.all([refreshProfile(), reload()]);
    const { data } = await supabase.from('member_reviews').select('decision, note').eq('member_id', session.user.id)
      .order('created_at', { ascending: false }).limit(1);
    const last = data?.[0] as { decision: string; note: string | null } | undefined;
    setReviewNote(last && last.decision !== 'approve' ? last.note : null);
    const { data: fee } = await supabase.from('member_fees').select('*').eq('member_id', session.user.id).eq('kind', 'registration').maybeSingle();
    setStarter(fee as MemberFee | null);
    const { data: mf } = await supabase.from('member_fees').select('*').eq('member_id', session.user.id).eq('kind', 'maintenance')
      .eq('status', 'due').order('period');
    setMaint((mf as MemberFee[]) ?? []);
    const { data: sv } = await supabase.from('member_savings').select('balance_minor').eq('member_id', session.user.id).maybeSingle();
    setSavings(Number((sv as { balance_minor: number } | null)?.balance_minor ?? 0));
  }, [session, refreshProfile, reload]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const active = profile?.status === 'active';
  const open = requests.filter(isOpen);
  const productName = (code: string) => products.find((p) => p.code === code)?.name ?? 'Financing';
  const first = profile?.full_name?.split(' ')[0];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <View style={styles.header}>
          <Avatar name={profile?.full_name ?? profile?.phone} />
          <View style={{ flex: 1 }}>
            <Text style={styles.hello}>{first ? `Habari, ${first}` : 'Habari'}</Text>
            <Text style={styles.sub}>{active ? 'Welcome back' : 'Let’s get you set up'}</Text>
          </View>
          {(profile?.role === 'admin' || profile?.role === 'operations') && (
            <Pressable onPress={() => router.push('/admin')} style={styles.adminBtn} accessibilityLabel="Open admin">
              <Ionicons name="shield-checkmark" size={20} color={colors.green} />
            </Pressable>
          )}
        </View>

        {(profile?.role === 'officer' || profile?.role === 'admin' || profile?.role === 'operations') && (
          <Card style={{ backgroundColor: colors.greenSoft }}>
            <ListItem icon="person-add-outline" title="Register a member" subtitle="Field officer: sign up a new member on this phone"
              onPress={() => router.push('/officer/quick')} />
            <ListItem icon="people-outline" title="People I registered" onPress={() => router.push('/officer')} />
          </Card>
        )}

        {profile?.status === 'pending_kyc' && (
          <Card>
            <IconCircle name="id-card-outline" tone="yellow" />
            <Text style={styles.cardTitle}>Open your Pesara account</Text>
            <Text style={styles.cardBody}>Takes about 5 minutes. Have your national ID ready. Once approved you get a member number and can request financing.</Text>
            {reviewNote && (
              <View style={styles.note}>
                <Text style={{ fontWeight: '700', color: colors.ink }}>Message from Pesara</Text>
                <Text style={{ color: colors.ink }}>{reviewNote}</Text>
              </View>
            )}
            <Button label={reviewNote ? 'Update my details' : 'Start'} onPress={() => router.push('/onboarding')} icon="arrow-forward" />
          </Card>
        )}
        {profile?.status === 'under_review' && (
          <Card>
            <IconCircle name="hourglass-outline" tone="yellow" />
            <Text style={styles.cardTitle}>We are checking your details</Text>
            <Text style={styles.cardBody}>
              {starter?.status === 'due'
                ? 'Pay your KSh 600 registration below so we can open your account. We usually finish within one working day.'
                : 'This usually takes one working day. We will send you an SMS when your account is open.'}
            </Text>
          </Card>
        )}
        {savings > 0 && (
          <Card>
            <ListItem icon="wallet-outline" tone="yellow" title={`Your savings: ${formatKsh(savings)}`} subtitle="Held for you by Pesara. Not Pesara's money." />
          </Card>
        )}
        {starter?.status === 'due' && (
          <FeeCard fee={starter} intro="A one-off KSh 600 to join Pesara." onPaid={load} />
        )}
        {starter?.status !== 'due' && maint.length > 0 && (
          <FeeCard fee={maint[0]} onPaid={load}
            intro={`KSh 200 a month keeps your Pesara account, records and SMS receipts running.${maint.length > 1 ? ` ${maint.length} months are due (${formatKsh(maint.length * 20000)}). Pay the oldest first, or give your field officer the total.` : ''} No penalty is ever added.`} />
        )}
        {(profile?.status === 'rejected' || profile?.status === 'suspended') && (
          <Card>
            <IconCircle name="alert-circle-outline" tone="red" />
            <Text style={styles.cardTitle}>{profile.status === 'rejected' ? 'We could not open your account' : 'Your account is on hold'}</Text>
            <Text style={styles.cardBody}>{reviewNote ?? 'Please contact Pesara for help.'}</Text>
          </Card>
        )}

        {active && (
          <>
            <BalanceCard
              summary={summary}
              memberNo={profile?.member_no ?? null}
              onPay={() => summary.next && router.push({ pathname: '/finance/[id]', params: { id: summary.next.requestId } })}
            />
            <View style={styles.quickRow}>
              <QuickAction icon="add-circle-outline" label="Get finance" onPress={() => router.push('/finance')} />
              <QuickAction icon="phone-portrait-outline" label="Pay" onPress={() => summary.next ? router.push({ pathname: '/finance/[id]', params: { id: summary.next.requestId } }) : router.push('/finance')} />
              <QuickAction icon="document-text-outline" label="Statement" onPress={() => router.push('/activity')} />
              <QuickAction icon="chatbubbles-outline" label="Help" onPress={() => router.push('/profile')} />
            </View>

            <Heading action={open.length ? 'See all' : undefined} onAction={() => router.push('/finance')}>Your financing</Heading>
            <Card>
              {open.length === 0 ? (
                <ListItem icon="sparkles-outline" tone="yellow" title="Nothing open right now" subtitle="Tap Get finance to start a request" onPress={() => router.push('/finance')} />
              ) : (
                open.slice(0, 3).map((r) => (
                  <ListItem
                    key={r.id}
                    icon={PRODUCT_ICON[r.product_code] ?? 'wallet'}
                    title={productName(r.product_code)}
                    subtitle={STATUS_LABEL[r.status]}
                    right={formatKsh(
                      r.status === 'offered' ? r.sale_price_minor : r.sale_price_minor != null ? r.sale_price_minor - r.paid_minor : r.requested_total_minor,
                    )}
                    rightSub={r.status === 'offered' ? 'offer' : r.sale_price_minor != null ? 'left' : 'requested'}
                    onPress={() => router.push({ pathname: '/finance/[id]', params: { id: r.id } })}
                  />
                ))
              )}
            </Card>

            {open.some((r) => r.status === 'offered') && (
              <Card style={{ backgroundColor: colors.yellowSoft }}>
                <Pill label="Action needed" tone="warn" />
                <Text style={styles.cardTitle}>You have an offer waiting</Text>
                <Text style={styles.cardBody}>Check the price and payment plan, then accept or decline.</Text>
                <Button
                  label="View offer"
                  onPress={() => router.push({ pathname: '/finance/[id]', params: { id: open.find((r) => r.status === 'offered')!.id } })}
                />
              </Card>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  hello: { fontSize: 20, fontWeight: '800', color: colors.ink },
  sub: { fontSize: 14, color: colors.muted },
  adminBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.greenSoft, alignItems: 'center', justifyContent: 'center' },
  quickRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
  quick: { alignItems: 'center', gap: 6, width: 76 },
  quickLabel: { fontSize: 12, fontWeight: '700', color: colors.ink },
  cardTitle: { fontSize: 18, fontWeight: '800', color: colors.ink },
  cardBody: { fontSize: 15, color: colors.muted, lineHeight: 22 },
  note: { backgroundColor: colors.yellowSoft, borderRadius: 12, padding: 12, gap: 2 },
});
