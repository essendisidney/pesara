import { Ionicons } from '@expo/vector-icons';
import { SafetyCard } from '@/components/safety-card';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MemberHome } from '@/components/member-home';
import { DeskHome } from '@/components/desk-home';
import { OfficerToday } from '@/components/officer-today';
import { AllFeesCard, FeeCard } from '@/components/fee-card';
import { SavingsCard } from '@/components/savings-card';
import { PullScrollView } from '@/components/refresh';
import { Avatar, Button, Card, Heading, IconCircle, ListItem, Pill, type IconName } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useLock } from '@/lib/lock';
import { isOpen, useFinancing } from '@/lib/financing';
import { formatKsh, todayIso } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { PRODUCT_ICON, STATUS_LABEL, type MemberFee } from '@/lib/types';
import { AdminMark } from '@/components/premium';
import { colors, fonts, shadow, space } from '@/theme';
import { useT } from '@/lib/i18n';
import { usePayTo } from '@/lib/pay-to';
import { dateLocale } from '@/lib/lang-state';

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
  const t = useT();
  const pay = usePayTo();
  const { products, requests, instalments, summary, reload } = useFinancing();
  const { canEnableFingerprint, enableFingerprint } = useLock();
  const [bioDismissed, setBioDismissed] = useState(() => {
    try { return typeof window !== 'undefined' && window.localStorage?.getItem('pesara.bio.later') === '1'; } catch { return false; }
  });
  const [reviewNote, setReviewNote] = useState<string | null>(null);
  const [starter, setStarter] = useState<MemberFee | null>(null);
  const [maint, setMaint] = useState<MemberFee[]>([]);
  const [dueFees, setDueFees] = useState<MemberFee[]>([]);
  const [savings, setSavings] = useState(0);
  const staff = profile?.role === 'officer' || profile?.role === 'admin' || profile?.role === 'operations';

  const load = useCallback(async () => {
    if (!session) return;
    // Everything at once, not one after another.
    const uid = session.user.id;
    const [, , rv, fee, mf, sv, all] = await Promise.all([
      refreshProfile(),
      reload(),
      supabase.from('member_reviews').select('decision, note').eq('member_id', uid).order('created_at', { ascending: false }).limit(1),
      supabase.from('member_fees').select('*').eq('member_id', uid).eq('kind', 'registration').maybeSingle(),
      supabase.from('member_fees').select('*').eq('member_id', uid).eq('kind', 'maintenance').eq('status', 'due').order('period'),
      supabase.from('member_savings').select('balance_minor').eq('member_id', uid).maybeSingle(),
      supabase.from('member_fees').select('*').eq('member_id', uid).eq('status', 'due').order('created_at'),
    ]);
    const last = rv.data?.[0] as { decision: string; note: string | null } | undefined;
    setReviewNote(last && last.decision !== 'approve' ? last.note : null);
    setStarter(fee.data as MemberFee | null);
    setMaint((mf.data as MemberFee[]) ?? []);
    // Upfront first so the claim sits on the order; then registration, then the oldest maintenance.
    const order = { upfront: 0, registration: 1, maintenance: 2 } as Record<string, number>;
    setDueFees(((all.data as MemberFee[]) ?? []).sort((a, b) => (order[a.kind] ?? 3) - (order[b.kind] ?? 3)));
    setSavings(Number((sv.data as { balance_minor: number } | null)?.balance_minor ?? 0));
  }, [session, refreshProfile, reload, staff]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const active = profile?.status === 'active';
  const open = requests.filter(isOpen);
  const productName = (code: string) => t(products.find((p) => p.code === code)?.name ?? 'Financing');
  const first = profile?.full_name?.split(' ')[0];
  // Staff only see their own member money when they actually have some: no empty "Get stock" blocks on a work phone.
  const ownMoney = open.length > 0 || (instalments as unknown[]).length > 0 || starter?.status === 'due' || maint.length > 0 || savings > 0;
  const showMember = !staff || ownMoney;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top']}>
      <PullScrollView contentContainerStyle={{ padding: space.lg, gap: 14, paddingBottom: 120 }} onRefresh={load}>
        <View style={styles.header}>
          <Avatar name={profile?.full_name ?? profile?.phone} />
          <View style={{ flex: 1 }}>
            <Text style={styles.hello}>{first ? `Habari, ${first}` : 'Habari'}</Text>
            <Text style={styles.sub}>{active ? new Date().toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' }) : t('Let’s get you set up')}</Text>
          </View>
          {(profile?.role === 'admin' || profile?.role === 'operations') && (
            <Pressable onPress={() => router.push('/admin')} accessibilityLabel={t('Open admin')} style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}>
              <AdminMark size={44} />
            </Pressable>
          )}
        </View>

        {canEnableFingerprint && !bioDismissed && (
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="finger-print" size={24} color={colors.yellow} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 15 }}>{t('Open Pesara with your fingerprint')}</Text>
              <Text style={{ color: colors.muted, fontSize: 13 }}>{t('No more typing your PIN on this phone.')}</Text>
            </View>
            <View style={{ gap: 6, alignItems: 'flex-end' }}>
              <Pressable onPress={async () => { if (await enableFingerprint()) setBioDismissed(true); }} accessibilityRole="button"
                style={{ backgroundColor: colors.green, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
                <Text style={{ color: '#fff', fontWeight: '700' }}>{t('Turn on')}</Text>
              </Pressable>
              <Pressable onPress={() => { setBioDismissed(true); try { window.localStorage.setItem('pesara.bio.later', '1'); } catch { /* fine */ } }} hitSlop={8}>
                <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '600' }}>{t('Not now')}</Text>
              </Pressable>
            </View>
          </Card>
        )}

        {staff && profile?.role !== 'officer' && <DeskHome />}

        {profile?.role === 'officer' && <OfficerToday />}

        {profile?.role === 'officer' && (
          <View style={styles.workGrid}>
            <WorkTile icon="repeat" label={t('Repeat order')} onPress={() => router.push('/officer/express')} />
            <WorkTile icon="calendar" label={t('Due & late')} onPress={() => router.push('/officer/repayments')} />
            <WorkTile icon="grid" label={t('More')} onPress={() => router.push('/officer')} />
          </View>
        )}

        {active && showMember && (
          <Pressable onPress={() => router.push('/pay')} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 16, padding: 14 }, pressed && { opacity: 0.9 }]}>
            <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="cash-outline" size={22} color={colors.yellow} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 15 }}>{t('Pay Pesara')}</Text>
              <Text style={{ color: colors.muted, fontSize: 13 }}>{t('Paybill {p} · Account {a}', { p: pay.paybill, a: pay.account })}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.muted} />
          </Pressable>
        )}
        {profile?.needs_details && (
          <Card style={{ backgroundColor: colors.yellowSoft }}>
            <IconCircle name="id-card-outline" tone="yellow" />
            <Text style={styles.cardTitle}>{t('Finish your details')}</Text>
            <Text style={styles.cardBody}>{t('Your account is open, but we still need your ID number, date of birth, ID photos and a selfie. Takes about 3 minutes.')}</Text>
            <Button label={t('Finish now')} onPress={() => router.push('/my-details')} icon="arrow-forward" />
          </Card>
        )}
        {profile?.status === 'pending_kyc' && (
          <Card>
            <IconCircle name="id-card-outline" tone="yellow" />
            <Text style={styles.cardTitle}>{t('Open your Pesara account')}</Text>
            <Text style={styles.cardBody}>{t('Takes about 5 minutes. Have your national ID ready. Once approved you get a member number and can request financing.')}</Text>
            {reviewNote && (
              <View style={styles.note}>
                <Text style={{ fontWeight: '700', color: colors.ink }}>{t('Message from Pesara')}</Text>
                <Text style={{ color: colors.ink }}>{reviewNote}</Text>
              </View>
            )}
            <Button label={reviewNote ? t('Update my details') : t('Start')} onPress={() => router.push('/onboarding')} icon="arrow-forward" />
          </Card>
        )}
        {profile?.status === 'under_review' && (
          <Card>
            <IconCircle name="hourglass-outline" tone="yellow" />
            <Text style={styles.cardTitle}>{t('We are checking your details')}</Text>
            <Text style={styles.cardBody}>
              {starter?.status === 'due'
                ? t('Pay your KSh 600 registration below so we can open your account. We usually finish within one working day.')
                : t('This usually takes one working day. We will send you an SMS when your account is open.')}
            </Text>
          </Card>
        )}
        {savings > 0 && session && <SavingsCard memberId={session.user.id} balance={savings} onChanged={load} />}
        {dueFees.length > 1 && <AllFeesCard fees={dueFees} onPaid={load} />}
        {dueFees.length <= 1 && starter?.status === 'due' && (
          <FeeCard fee={starter} intro={t('A one-off KSh 600 to join Pesara.')} onPaid={load} />
        )}
        {dueFees.length <= 1 && starter?.status !== 'due' && maint.length > 0 && (
          <FeeCard fee={maint[0]} onPaid={load}
            intro={`${t('KSh 200 a month keeps your Pesara account, records and SMS receipts running.')}${maint.length > 1 ? ` ${t('{n} months are due ({amount}). Pay the oldest first, or give your field officer the total.', { n: maint.length, amount: formatKsh(maint.length * 20000) })}` : ''} ${t('No penalty is ever added.')}`} />
        )}
        {(profile?.status === 'rejected' || profile?.status === 'suspended') && (
          <Card>
            <IconCircle name="alert-circle-outline" tone="red" />
            <Text style={styles.cardTitle}>{profile.status === 'rejected' ? t('We could not open your account') : t('Your account is on hold')}</Text>
            <Text style={styles.cardBody}>{reviewNote ?? t('Please contact Pesara for help.')}</Text>
          </Card>
        )}

        {active && showMember && (
          <>
            <MemberHome summary={summary} requests={requests} instalments={instalments as never} savingsMinor={savings} today={todayIso()} />

            {open.length > 0 && <Heading action={t('See all')} onAction={() => router.push('/finance')}>{t('My orders')}</Heading>}
            {open.length > 0 && <Card>
              {(
                open.slice(0, 3).map((r) => (
                  <ListItem
                    key={r.id}
                    icon={PRODUCT_ICON[r.product_code] ?? 'wallet'}
                    title={productName(r.product_code)}
                    subtitle={t(STATUS_LABEL[r.status])}
                    right={formatKsh(
                      r.status === 'offered' ? r.sale_price_minor : r.sale_price_minor != null ? r.sale_price_minor - r.paid_minor : r.requested_total_minor,
                    )}
                    rightSub={r.status === 'offered' ? t('offer') : r.sale_price_minor != null ? t('left') : t('requested')}
                    onPress={() => router.push({ pathname: '/finance/[id]', params: { id: r.id } })}
                  />
                ))
              )}
            </Card>}

            {open.some((r) => r.status === 'offered') && (
              <Card style={{ backgroundColor: colors.yellowSoft }}>
                <Pill label={t('Action needed')} tone="warn" />
                <Text style={styles.cardTitle}>{t('You have an offer waiting')}</Text>
                <Text style={styles.cardBody}>{t('Check the price and payment plan, then accept or decline.')}</Text>
                <Button
                  label={t('View offer')}
                  onPress={() => router.push({ pathname: '/finance/[id]', params: { id: open.find((r) => r.status === 'offered')!.id } })}
                />
              </Card>
            )}
            {!staff && <SafetyCard />}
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
  adminBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center', ...shadow },
  quickRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  quick: { alignItems: 'center', gap: 8, flex: 1 },
  quickTile: { width: '100%', aspectRatio: 1.15, maxHeight: 72, borderRadius: 20, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', ...shadow },
  quickLabel: { fontSize: 12, fontWeight: '700', color: colors.ink },
  workGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  workTile: { flexBasis: '30%', flexGrow: 1, backgroundColor: colors.green, borderRadius: 20, paddingVertical: 16, alignItems: 'center', gap: 6 },
  today: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.card, borderRadius: 22, padding: 16, ...shadow },
  todayLabel: { fontSize: 12, fontWeight: '700', color: colors.muted, letterSpacing: 0.2 },
  todayMain: { fontSize: 19, fontFamily: fonts.display, color: colors.ink, letterSpacing: -0.3 },
  todaySub: { fontSize: 13, color: colors.muted },
  todayBadge: { width: 46, height: 46, borderRadius: 15, backgroundColor: colors.greenSoft, alignItems: 'center', justifyContent: 'center' },
  workLabel: { fontSize: 12, fontWeight: '700', color: '#fff' },
  cardTitle: { fontSize: 19, fontFamily: fonts.display, color: colors.ink, letterSpacing: -0.3 },
  cardBody: { fontSize: 15, color: colors.muted, lineHeight: 22 },
  note: { backgroundColor: colors.yellowSoft, borderRadius: 14, padding: 12, gap: 2 },
});
