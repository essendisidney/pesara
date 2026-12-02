import { AdminMark } from '@/components/premium';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar, Card, ListItem, Pill, Segmented, Title } from '@/components/ui';
import { useAppearance, type AppearancePref } from '@/lib/appearance';
import { useLang, type Lang } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import { confirmAction } from '@/lib/confirm';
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

export default function Profile() {
  const { session, profile } = useAuth();
  const { lang, setLang, t } = useLang();
  const { pref, setPref, mode } = useAppearance();
  const { forgetPinAndSignOut, canEnableFingerprint, enableFingerprint, disableFingerprint, biometricAvailable } = useLock();
  const [bioMsg, setBioMsg] = useState<string | null>(null);
  const webBio = Platform.OS === 'web';
  const [duka, setDuka] = useState<Duka | null>(null);
  const [isStaff, setIsStaff] = useState(false);

  useFocusEffect(useCallback(() => {
    if (!session) return;
    supabase.from('dukas').select('*').eq('owner_id', session.user.id).maybeSingle().then(({ data }) => setDuka(data as Duka | null));
    supabase.from('employees').select('id').eq('profile_id', session.user.id).maybeSingle().then(({ data }) => setIsStaff(!!data));
  }, [session]));

  function signOut() {
    confirmAction(t('Sign out?'), t('Next time you will sign in with an SMS code and choose your PIN again.'), t('Sign out'), forgetPinAndSignOut);
  }

  function changePin() {
    confirmAction(t('Change PIN'), t('Confirm your phone with an SMS code, then choose a new PIN.'), t('Continue'), forgetPinAndSignOut);
  }

  const s = profile ? STATUS[profile.status] : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: 14, paddingBottom: 120 }}>
        <Title>{t('Profile')}</Title>
        <Card style={{ backgroundColor: colors.green }}>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <Avatar name={profile?.full_name ?? profile?.phone} size={56} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.name}>{profile?.full_name ?? t('New member')}</Text>
              <Text style={styles.light}>{profile ? formatKenyanPhone(profile.phone) : ''}</Text>
            </View>
            {s && <Pill label={t(s.label)} tone={s.tone} />}
          </View>
          <View style={styles.memberBox}>
            <Text style={styles.memberLabel}>{t('Member number')}</Text>
            <Text style={styles.memberNo}>{profile?.member_no ?? t('Given when your account is approved')}</Text>
          </View>
        </Card>

        {duka && (
          <Card>
            <ListItem icon="storefront-outline" title={duka.name} subtitle={`${duka.business_type} · ${duka.town}, ${duka.county}`} />
            <ListItem icon="trending-up-outline" title={t('Usual daily sales')} right={formatKsh(duka.daily_sales_minor)} />
            {duka.till_number && <ListItem icon="card-outline" title={t('M-Pesa till')} right={duka.till_number} />}
          </Card>
        )}

        <Card>
          <Segmented<Lang> label={t('Language')} value={lang} onChange={setLang}
            options={[{ value: 'en', label: 'English' }, { value: 'sw', label: 'Kiswahili' }]} />
          <Segmented<AppearancePref> label={t('Look')} value={pref} onChange={setPref}
            options={[{ value: 'auto', label: t('Auto') }, { value: 'light', label: t('Day') }, { value: 'dark', label: t('Night') }]} />
          <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>
            {pref === 'auto' ? t('Auto turns dark from 7pm to 6am. Now: {mode}.', { mode: mode === 'dark' ? t('Night') : t('Day') }) : t('Stays the same all day.')}
          </Text>
        </Card>

        <Card>
          {profile?.status === 'pending_kyc' && <ListItem icon="id-card-outline" tone="yellow" title={t('Finish opening your account')} onPress={() => router.push('/onboarding')} />}
          <ListItem icon="keypad-outline" title={t('Change PIN')} onPress={changePin} />
          {canEnableFingerprint && (
            <ListItem icon="finger-print" title={t('Unlock with fingerprint')} subtitle={t('Use this phone’s fingerprint or face instead of typing your PIN')}
              onPress={async () => setBioMsg((await enableFingerprint()) ? t('Fingerprint unlock is on for this phone.') : t('Fingerprint was not set up. Try again.'))} />
          )}
          {webBio && biometricAvailable && (
            <ListItem icon="finger-print" tone="green" title={t('Fingerprint unlock is on')} subtitle={t('Tap to turn it off on this phone')}
              onPress={() => confirmAction(t('Turn off fingerprint?'), t('You will unlock Pesara with your PIN.'), t('Turn off'), () => { disableFingerprint(); setBioMsg(t('Fingerprint unlock is off.')); })} />
          )}
          {bioMsg && <Text style={{ color: colors.good, fontWeight: '700' }}>{bioMsg}</Text>}
          <ListItem icon="call-outline" title={t('Call Pesara')} subtitle="0722 210 711" onPress={() => Linking.openURL('tel:+254722210711')} />
          <ListItem icon="globe-outline" title="pesara.ke" onPress={() => Linking.openURL('https://pesara.ke')} />
          {profile?.role === 'member' && <ListItem icon="help-buoy-outline" title={t('Report a problem')} subtitle={t('Payments, your officer, orders or fees')} onPress={() => router.push('/help')} />}
          {isStaff && <ListItem icon="briefcase-outline" title={t('My work')} subtitle={t('Contract, payslips and targets')} onPress={() => router.push('/work')} />}
          {(profile?.role === 'officer' || profile?.role === 'admin' || profile?.role === 'operations') && <ListItem icon="book-outline" title={t('Staff guides')} subtitle={t('How we work, as a stamped PDF')} onPress={() => router.push('/guides')} />}
          {(profile?.role === 'officer' || profile?.role === 'admin' || profile?.role === 'operations') && (
            <ListItem icon="person-add-outline" title={t('Field officer')} subtitle={t('Register members and see their status')} onPress={() => router.push('/officer')} />
          )}
          {profile?.role === 'member' && <ListItem icon="ribbon-outline" title={t('My Pesara record')} subtitle={t('Repayment history to share')} onPress={() => router.push('/my-record')} />}
          {(profile?.role === 'admin' || profile?.role === 'operations') && <ListItem icon="grid-outline" iconNode={<AdminMark size={44} />} title={profile?.role === 'operations' ? 'Operations' : 'Admin'} subtitle={t('Review members and requests')} onPress={() => router.push('/admin')} />}
          <ListItem icon="log-out-outline" tone="red" title={t('Sign out')} onPress={signOut} />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  name: { color: '#fff', fontSize: 18, fontWeight: '800' },
  light: { color: 'rgba(255,255,255,0.75)', fontSize: 14 },
  memberBox: { marginTop: 10, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 14, padding: 14, gap: 2 },
  memberLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '600', letterSpacing: 0.3 },
  memberNo: { color: '#D2B27C', fontSize: 22, fontFamily: fonts.figure, letterSpacing: 1.5, fontVariant: ['lining-nums'] },
});
