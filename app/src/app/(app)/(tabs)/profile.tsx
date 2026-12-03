// Profile: who you are at Pesara, your record at a glance, and every setting in clearly named groups,
// the way good banking apps lay out an account page. Staff tools sit in their own group.
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BRASS, BRASS_SOFT } from '@/components/lux';
import { AdminMark, H } from '@/components/premium';
import { ToggleRow } from '@/components/toggle';
import { Avatar, Card, ListItem, Pill, Title } from '@/components/ui';
import { useAppearance, type AppearancePref } from '@/lib/appearance';
import { useAuth } from '@/lib/auth';
import { confirmAction } from '@/lib/confirm';
import { useLang, type Lang } from '@/lib/i18n';
import { useLock } from '@/lib/lock';
import { formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import type { Duka } from '@/lib/types';
import { colors, fonts, space } from '@/theme';

const STATUS = {
  pending_kyc: { label: 'Not set up', tone: 'warn' },
  under_review: { label: 'Under review', tone: 'warn' },
  active: { label: 'Active', tone: 'good' },
  suspended: { label: 'On hold', tone: 'bad' },
  rejected: { label: 'Not approved', tone: 'bad' },
} as const;

type Rec = { since: string | null; orders_completed: number; payments: number; on_time: number; streak: number };

function copy(text: string) {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) return navigator.clipboard.writeText(text);
  return Promise.resolve();
}

/** A named group: a small title over one card, like iOS settings. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.groupTitle}>{title}</Text>
      <Card style={{ paddingVertical: 6 }}>{children}</Card>
    </View>
  );
}

export default function Profile() {
  const { session, profile } = useAuth();
  const { lang, setLang, t } = useLang();
  const { pref, setPref, mode } = useAppearance();
  const { forgetPinAndSignOut, canEnableFingerprint, enableFingerprint, disableFingerprint, biometricAvailable } = useLock();
  const [bioMsg, setBioMsg] = useState<string | null>(null);
  const webBio = Platform.OS === 'web';
  const [duka, setDuka] = useState<Duka | null>(null);
  const [isStaff, setIsStaff] = useState(false);
  const [rec, setRec] = useState<Rec | null>(null);
  const [copied, setCopied] = useState(false);

  const role = profile?.role;
  const member = role === 'member';
  const staffRole = role === 'officer' || role === 'admin' || role === 'operations';

  useFocusEffect(useCallback(() => {
    if (!session) return;
    supabase.from('dukas').select('*').eq('owner_id', session.user.id).maybeSingle().then(({ data }) => setDuka(data as Duka | null));
    supabase.from('employees').select('id').eq('profile_id', session.user.id).maybeSingle().then(({ data }) => setIsStaff(!!data));
    supabase.rpc('my_record').then(({ data }) => setRec((data as Rec | null) ?? null));
  }, [session]));

  function signOut() {
    confirmAction(t('Sign out?'), t('Next time you will sign in with an SMS code and choose your PIN again.'), t('Sign out'), forgetPinAndSignOut);
  }
  function changePin() {
    confirmAction(t('Change PIN'), t('Confirm your phone with an SMS code, then choose a new PIN.'), t('Continue'), forgetPinAndSignOut);
  }
  function aboutData() {
    confirmAction(
      t('Your data at Pesara'),
      t('Pesara keeps your ID, photos and payment records safely, only to serve you and as Kenyan law requires. They are never sold. You can ask for a copy, or ask us to correct anything, by calling 0722 210 711.'),
      t('Call Pesara'), () => Linking.openURL('tel:+254722210711'), t('Close'),
    );
  }

  const s = profile ? STATUS[profile.status] : null;
  const verified = profile?.status === 'active' && !profile?.needs_details;
  const since = rec?.since ? new Date(rec.since).toLocaleDateString(lang === 'sw' ? 'sw-KE' : 'en-GB', { month: 'long', year: 'numeric' }) : null;
  const onTime = rec && rec.payments > 0 ? `${Math.round((rec.on_time / rec.payments) * 100)}%` : '—';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: 18, paddingBottom: 130 }}>
        <Title>{t('Profile')}</Title>

        {/* Who you are */}
        <View style={styles.hero}>
          <View pointerEvents="none" style={styles.ring} />
          <View pointerEvents="none" style={styles.ring2} />
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <Avatar name={profile?.full_name ?? profile?.phone} size={58} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.name} numberOfLines={2}>{profile?.full_name ?? t('New member')}</Text>
              <Text style={styles.light}>{profile ? formatKenyanPhone(profile.phone) : ''}</Text>
            </View>
            {s && <Pill label={t(s.label)} tone={s.tone} />}
          </View>

          <View style={styles.cardRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.small}>{t('Member number')}</Text>
              <Text style={styles.memberNo}>{profile?.member_no ?? '—'}</Text>
            </View>
            {profile?.member_no && (
              <Pressable accessibilityRole="button" accessibilityLabel={t('Copy {what}', { what: t('Member number') })}
                onPress={async () => { await copy(profile.member_no!); setCopied(true); setTimeout(() => setCopied(false), 1600); }}
                style={styles.copy} hitSlop={8}>
                <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={15} color="#D2B27C" />
                <Text style={{ color: '#D2B27C', fontWeight: '700', fontSize: 12.5 }}>{copied ? t('Copied') : t('Copy')}</Text>
              </Pressable>
            )}
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <View style={styles.chip}>
              <Ionicons name={verified ? 'shield-checkmark' : 'shield-outline'} size={14} color={verified ? H.mint : '#FFD27A'} />
              <Text style={styles.chipText}>{verified ? t('ID verified') : t('ID not finished')}</Text>
            </View>
            {since && (
              <View style={styles.chip}>
                <Ionicons name="calendar-outline" size={14} color={H.soft} />
                <Text style={styles.chipText}>{t('Member since {date}', { date: since })}</Text>
              </View>
            )}
          </View>
        </View>

        {/* Your record, at a glance */}
        {member && rec && (
          <Pressable accessibilityRole="button" onPress={() => router.push('/my-record')}
            style={({ pressed }) => [styles.record, pressed && { opacity: 0.9 }]}>
            {[
              { v: String(rec.orders_completed ?? 0), l: t('Orders paid off') },
              { v: onTime, l: t('Paid on time') },
              { v: String(rec.streak ?? 0), l: t('On-time streak') },
            ].map((x, i) => (
              <View key={x.l} style={[{ flex: 1, gap: 2, alignItems: 'center' }, i > 0 && { borderLeftWidth: 1, borderLeftColor: colors.line }]}>
                <Text style={styles.recordFig}>{x.v}</Text>
                <Text style={styles.recordLabel} numberOfLines={1}>{x.l}</Text>
              </View>
            ))}
          </Pressable>
        )}

        {(profile?.status === 'pending_kyc') && (
          <Card style={{ borderWidth: 1, borderColor: BRASS }}>
            <ListItem icon="id-card-outline" tone="yellow" title={t('Finish opening your account')} subtitle={t('Add your ID, photos and shop details')} onPress={() => router.push('/onboarding')} />
          </Card>
        )}

        {staffRole && (
          <Group title={t('Work')}>
            {(role === 'admin' || role === 'operations') && <ListItem icon="grid-outline" iconNode={<AdminMark size={40} />} title={role === 'operations' ? 'Operations' : 'Admin'} subtitle={t('Review members and requests')} onPress={() => router.push('/admin')} />}
            <ListItem icon="person-add-outline" title={t('Field officer')} subtitle={t('Register members and see their status')} onPress={() => router.push('/officer')} />
            {isStaff && <ListItem icon="briefcase-outline" title={t('My work')} subtitle={t('Contract, payslips and targets')} onPress={() => router.push('/work')} />}
            {isStaff && <ListItem icon="document-text-outline" title={t('My staff details')} subtitle={t('ID, KRA, NSSF, SHA, pay and next of kin')} onPress={() => router.push('/staff-details')} />}
            <ListItem icon="book-outline" title={t('Staff guides')} subtitle={t('How we work, as a stamped PDF')} onPress={() => router.push('/guides')} />
          </Group>
        )}

        <Group title={t('Account')}>
          <ListItem icon="person-circle-outline" title={t('My details')} subtitle={t('Name, ID and phone on your account')} onPress={() => router.push('/my-details')} />
          {member && <ListItem icon="ribbon-outline" title={t('My Pesara record')} subtitle={t('Repayment history to share')} onPress={() => router.push('/my-record')} />}
          {member && <ListItem icon="card-outline" title={t('How to pay')} subtitle={t('Paybill, account and the payment sign')} onPress={() => router.push('/pay')} />}
          {duka && <ListItem icon="storefront-outline" title={duka.name} subtitle={`${duka.business_type} · ${duka.town}${duka.daily_sales_minor ? ` · ${t('about {amount} a day', { amount: formatKsh(duka.daily_sales_minor) })}` : ''}`} />}
        </Group>

        <Group title={t('Security')}>
          <ListItem icon="keypad-outline" title={t('Change PIN')} onPress={changePin} />
          {(canEnableFingerprint || (webBio && biometricAvailable)) && (
            <ToggleRow icon="finger-print" title={t('Unlock with fingerprint')} subtitle={t('Use this phone’s fingerprint or face instead of typing your PIN')}
              value={biometricAvailable}
              onChange={async (on) => {
                if (on) setBioMsg((await enableFingerprint()) ? t('Fingerprint unlock is on for this phone.') : t('Fingerprint was not set up. Try again.'));
                else confirmAction(t('Turn off fingerprint?'), t('You will unlock Pesara with your PIN.'), t('Turn off'), () => { disableFingerprint(); setBioMsg(t('Fingerprint unlock is off.')); });
              }} />
          )}
          {bioMsg && <Text style={{ color: colors.good, fontWeight: '700', paddingHorizontal: 4 }}>{bioMsg}</Text>}
          <ListItem icon="lock-closed-outline" title={t('Pesara locks itself')} subtitle={t('Asks for your PIN after 5 minutes away')} />
        </Group>

        <Group title={t('Preferences')}>
          <ToggleRow icon="language-outline" title="Kiswahili" subtitle={t('Show the app in Kiswahili')}
            value={lang === 'sw'} onChange={(on) => setLang((on ? 'sw' : 'en') as Lang)} />
          <ToggleRow icon="time-outline" title={t('Follow the time of day')} subtitle={t('Night look from 7pm to 6am')}
            value={pref === 'auto'} onChange={(on) => setPref((on ? 'auto' : mode) as AppearancePref)} />
          <ToggleRow icon="moon-outline" title={t('Night look')} subtitle={pref === 'auto' ? t('Set by the time of day. Now: {mode}.', { mode: mode === 'dark' ? t('Night') : t('Day') }) : t('Dark screens, easier on the eyes at night')}
            value={mode === 'dark'} disabled={pref === 'auto'} onChange={(on) => setPref((on ? 'dark' : 'light') as AppearancePref)} />
        </Group>

        <Group title={t('Help')}>
          <ListItem icon="call-outline" title={t('Call Pesara')} subtitle="0722 210 711" onPress={() => Linking.openURL('tel:+254722210711')} />
          <ListItem icon="logo-whatsapp" title={t('WhatsApp Pesara')} subtitle="0722 210 711" onPress={() => Linking.openURL('https://wa.me/254722210711')} />
          {member && <ListItem icon="help-buoy-outline" title={t('Report a problem')} subtitle={t('Payments, your officer, orders or fees')} onPress={() => router.push('/help')} />}
          <ListItem icon="globe-outline" title="pesara.ke" onPress={() => Linking.openURL('https://pesara.ke')} />
        </Group>

        <Group title={t('Privacy')}>
          <ListItem icon="document-lock-outline" title={t('Your data at Pesara')} subtitle={t('What we keep and how to get a copy')} onPress={aboutData} />
        </Group>

        <Pressable accessibilityRole="button" onPress={signOut} style={({ pressed }) => [styles.signOut, pressed && { opacity: 0.8 }]}>
          <Ionicons name="log-out-outline" size={18} color={colors.danger} />
          <Text style={{ color: colors.danger, fontWeight: '700', fontSize: 15 }}>{t('Sign out')}</Text>
        </Pressable>

        <Text style={styles.footer}>{t('Pesara Limited · Nairobi · No interest, ever')}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: H.bg, borderRadius: 26, padding: 20, gap: 16, overflow: 'hidden', borderWidth: 1, borderColor: BRASS },
  ring: { position: 'absolute', right: -70, top: -70, width: 190, height: 190, borderRadius: 95, borderWidth: 1, borderColor: 'rgba(210,178,124,0.38)' },
  ring2: { position: 'absolute', right: -40, top: -40, width: 130, height: 130, borderRadius: 65, borderWidth: 1, borderColor: 'rgba(210,178,124,0.22)' },
  name: { color: H.cream, fontSize: 22, fontFamily: fonts.figure, letterSpacing: -0.2 },
  light: { color: H.soft, fontSize: 14 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, borderTopColor: BRASS_SOFT, paddingTop: 14 },
  small: { color: H.soft, fontSize: 12, fontWeight: '600', letterSpacing: 0.3 },
  memberNo: { color: '#D2B27C', fontSize: 24, fontFamily: fonts.figure, letterSpacing: 1.5, fontVariant: ['lining-nums'] },
  copy: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: BRASS, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  chipText: { color: H.cream, fontSize: 12.5, fontWeight: '600' },
  record: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 20, borderWidth: 1, borderColor: colors.line, paddingVertical: 16 },
  recordFig: { fontFamily: fonts.figure, fontSize: 26, color: colors.ink, fontVariant: ['lining-nums', 'tabular-nums'] },
  recordLabel: { fontSize: 12, color: colors.muted, fontWeight: '600' },
  groupTitle: { fontSize: 13, fontWeight: '700', color: colors.muted, letterSpacing: 0.3, paddingHorizontal: 4 },
  signOut: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  footer: { textAlign: 'center', color: colors.muted, fontSize: 12 },
});
