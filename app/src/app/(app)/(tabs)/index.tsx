import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BalanceCard } from '@/components/balance-card';
import { FeeCard } from '@/components/fee-card';
import { SavingsCard } from '@/components/savings-card';
import { PullScrollView } from '@/components/refresh';
import { Avatar, Button, Card, Heading, IconCircle, ListItem, Pill, type IconName } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useLock } from '@/lib/lock';
import { isOpen, useFinancing } from '@/lib/financing';
import { formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { PRODUCT_ICON, STATUS_LABEL, type MemberFee } from '@/lib/types';
import { colors, fonts, shadow, space } from '@/theme';

function QuickAction({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.quick, pressed && { transform: [{ scale: 0.95 }] }]} accessibilityRole="button">
      <View style={styles.quickTile}><Ionicons name={icon} size={24} color={colors.green} /></View>
      <Text style={styles.quickLabel}>{label}</Text>
    </Pressable>
  );
}

// Field officer shortcuts: dark tiles so the work tools stand apart from the member's own money.
function WorkTile({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.workTile, pressed && { transform: [{ scale: 0.95 }] }]}>
      <Ionicons name={icon} size={22} color={colors.yellow} />
      <Text style={styles.workLabel} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export default function Home() {
  const { session, profile, refreshProfile } = useAuth();
  const { products, requests, summary, reload } = useFinancing();
  const { canEnableFingerprint, enableFingerprint } = useLock();
  const [bioDismissed, setBioDismissed] = useState(() => {
    try { return typeof window !== 'undefined' && window.localStorage?.getItem('pesara.bio.later') === '1'; } catch { return false; }
  });
  const [reviewNote, setReviewNote] = useState<string | null>(null);
  const [starter, setStarter] = useState<MemberFee | null>(null);
  const [maint, setMaint] = useState<MemberFee[]>([]);
  const [savings, setSavings] = useState(0);

  const load = useCallback(async () => {
    if (!session) return;
    // Everything at once, not one after another.
    const uid = session.user.id;
    const [, , rv, fee, mf, sv] = await Promise.all([
      refreshProfile(),
      reload(),
      supabase.from('member_reviews').select('decision, note').eq('member_id', uid).order('created_at', { ascending: false }).limit(1),
      supabase.from('member_fees').select('*').eq('member_id', uid).eq('kind', 'registration').maybeSingle(),
      supabase.from('member_fees').select('*').eq('member_id', uid).eq('kind', 'maintenance').eq('status', 'due').order('period'),
      supabase.from('member_savings').select('balance_minor').eq('member_id', uid).maybeSingle(),
    ]);
    const last = rv.data?.[0] as { decision: string; note: string | null } | undefined;
    setReviewNote(last && last.decision !== 'approve' ? last.note : null);
    setStarter(fee.data as MemberFee | null);
    setMaint((mf.data as MemberFee[]) ?? []);
    setSavings(Number((sv.data as { balance_minor: number } | null)?.balance_minor ?? 0));
  }, [session, refreshProfile, reload]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const active = profile?.status === 'active';
  const open = requests.filter(isOpen);
  const productName = (code: string) => products.find((p) => p.code === code)?.name ?? 'Financing';
  const first = profile?.full_name?.split(' ')[0];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top']}>
      <PullScrollView contentContainerStyle={{ padding: space.lg, gap: 14, paddingBottom: 120 }} onRefresh={load}>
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

        {canEnableFingerprint && !bioDismissed && (
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="finger-print" size={24} color={colors.yellow} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 15 }}>Open Pesara with your fingerprint</Text>
              <Text style={{ color: colors.muted, fontSize: 13 }}>No more typing your PIN on this phone.</Text>
            </View>
            <View style={{ gap: 6, alignItems: 'flex-end' }}>
              <Pressable onPress={async () => { if (await enableFingerprint()) setBioDismissed(true); }} accessibilityRole="button"
                style={{ backgroundColor: colors.green, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
                <Text style={{ color: '#fff', fontWeight: '700' }}>Turn on</Text>
              </Pressable>
              <Pressable onPress={() => { setBioDismissed(true); try { window.localStorage.setItem('pesara.bio.later', '1'); } catch { /* fine */ } }} hitSlop={8}>
                <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '600' }}>Not now</Text>
              </Pressable>
            </View>
          </Card>
        )}

        {(profile?.role === 'officer' || profile?.role === 'admin' || profile?.role === 'operations') && (
          <View style={styles.workRow}>
            <WorkTile icon="person-add" label="Register" onPress={() => router.push('/officer/quick')} />
            <WorkTile icon="cart" label="Express" onPress={() => router.push('/officer/express')} />
            <WorkTile icon="calculator" label="Calculator" onPress={() => router.push('/calculator')} />
            <WorkTile icon="calendar" label="Due" onPress={() => router.push('/officer/repayments')} />
            <WorkTile icon="people" label="People" onPress={() => router.push('/officer')} />
          </View>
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
        {savings > 0 && session && <SavingsCard memberId={session.user.id} balance={savings} onChanged={load} />}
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
              <QuickAction icon="calculator-outline" label="Prices" onPress={() => router.push('/calculator')} />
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
      </PullScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 2 },
  hello: { fontSize: 24, fontFamily: fonts.display, color: colors.ink, letterSpacing: -0.6 },
  sub: { fontSize: 14, color: colors.muted },
  adminBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', ...shadow },
  quickRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  quick: { alignItems: 'center', gap: 8, flex: 1 },
  quickTile: { width: '100%', aspectRatio: 1.15, maxHeight: 72, borderRadius: 20, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', ...shadow },
  quickLabel: { fontSize: 12, fontWeight: '700', color: colors.ink },
  workRow: { flexDirection: 'row', gap: 10 },
  workTile: { flex: 1, backgroundColor: colors.green, borderRadius: 20, paddingVertical: 14, alignItems: 'center', gap: 6 },
  workLabel: { fontSize: 12, fontWeight: '700', color: '#fff' },
  cardTitle: { fontSize: 19, fontFamily: fonts.display, color: colors.ink, letterSpacing: -0.3 },
  cardBody: { fontSize: 15, color: colors.muted, lineHeight: 22 },
  note: { backgroundColor: colors.yellowSoft, borderRadius: 14, padding: 12, gap: 2 },
});
