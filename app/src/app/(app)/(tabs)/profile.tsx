import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar, Card, ListItem, Pill, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { confirmAction } from '@/lib/confirm';
import { useLock } from '@/lib/lock';
import { formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import type { Duka } from '@/lib/types';
import { colors, space } from '@/theme';

const STATUS = {
  pending_kyc: { label: 'Not set up', tone: 'warn' },
  under_review: { label: 'Under review', tone: 'warn' },
  active: { label: 'Active', tone: 'good' },
  suspended: { label: 'On hold', tone: 'bad' },
  rejected: { label: 'Not approved', tone: 'bad' },
} as const;

export default function Profile() {
  const { session, profile } = useAuth();
  const { forgetPinAndSignOut, canEnableFingerprint, enableFingerprint, disableFingerprint, biometricAvailable } = useLock();
  const [bioMsg, setBioMsg] = useState<string | null>(null);
  const webBio = Platform.OS === 'web';
  const [duka, setDuka] = useState<Duka | null>(null);

  useFocusEffect(useCallback(() => {
    if (!session) return;
    supabase.from('dukas').select('*').eq('owner_id', session.user.id).maybeSingle().then(({ data }) => setDuka(data as Duka | null));
  }, [session]));

  function signOut() {
    confirmAction('Sign out?', 'Next time you will sign in with an SMS code and choose your PIN again.', 'Sign out', forgetPinAndSignOut);
  }

  function changePin() {
    confirmAction('Change PIN', 'Confirm your phone with an SMS code, then choose a new PIN.', 'Continue', forgetPinAndSignOut);
  }

  const s = profile ? STATUS[profile.status] : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: 14, paddingBottom: 120 }}>
        <Title>Profile</Title>
        <Card style={{ backgroundColor: colors.green }}>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <Avatar name={profile?.full_name ?? profile?.phone} size={56} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.name}>{profile?.full_name ?? 'New member'}</Text>
              <Text style={styles.light}>{profile ? formatKenyanPhone(profile.phone) : ''}</Text>
            </View>
            {s && <Pill label={s.label} tone={s.tone} />}
          </View>
          <View style={styles.memberBox}>
            <Text style={styles.memberLabel}>Member number</Text>
            <Text style={styles.memberNo}>{profile?.member_no ?? 'Given when your account is approved'}</Text>
          </View>
        </Card>

        {duka && (
          <Card>
            <ListItem icon="storefront-outline" title={duka.name} subtitle={`${duka.business_type} · ${duka.town}, ${duka.county}`} />
            <ListItem icon="trending-up-outline" title="Usual daily sales" right={formatKsh(duka.daily_sales_minor)} />
            {duka.till_number && <ListItem icon="card-outline" title="M-Pesa till" right={duka.till_number} />}
          </Card>
        )}

        <Card>
          {profile?.status === 'pending_kyc' && <ListItem icon="id-card-outline" tone="yellow" title="Finish opening your account" onPress={() => router.push('/onboarding')} />}
          <ListItem icon="keypad-outline" title="Change PIN" onPress={changePin} />
          {canEnableFingerprint && (
            <ListItem icon="finger-print" title="Unlock with fingerprint" subtitle="Use this phone's fingerprint or face instead of typing your PIN"
              onPress={async () => setBioMsg((await enableFingerprint()) ? 'Fingerprint unlock is on for this phone.' : 'Fingerprint was not set up. Try again.')} />
          )}
          {webBio && biometricAvailable && (
            <ListItem icon="finger-print" tone="green" title="Fingerprint unlock is on" subtitle="Tap to turn it off on this phone"
              onPress={() => confirmAction('Turn off fingerprint?', 'You will unlock Pesara with your PIN.', 'Turn off', () => { disableFingerprint(); setBioMsg('Fingerprint unlock is off.'); })} />
          )}
          {bioMsg && <Text style={{ color: colors.good, fontWeight: '700' }}>{bioMsg}</Text>}
          <ListItem icon="call-outline" title="Call Pesara" subtitle="0722 210 711" onPress={() => Linking.openURL('tel:+254722210711')} />
          <ListItem icon="globe-outline" title="pesara.ke" onPress={() => Linking.openURL('https://pesara.ke')} />
          {profile?.role === 'member' && <ListItem icon="help-buoy-outline" title="Report a problem" subtitle="Payments, your officer, orders or fees" onPress={() => router.push('/help')} />}
          {(profile?.role === 'officer' || profile?.role === 'admin' || profile?.role === 'operations') && (
            <ListItem icon="person-add-outline" title="Field officer" subtitle="Register members and see their status" onPress={() => router.push('/officer')} />
          )}
          {(profile?.role === 'admin' || profile?.role === 'operations') && <ListItem icon="shield-checkmark-outline" title={profile?.role === 'operations' ? 'Operations' : 'Admin'} subtitle="Review members and requests" onPress={() => router.push('/admin')} />}
          <ListItem icon="log-out-outline" tone="red" title="Sign out" onPress={signOut} />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  name: { color: '#fff', fontSize: 18, fontWeight: '800' },
  light: { color: 'rgba(255,255,255,0.75)', fontSize: 14 },
  memberBox: { marginTop: 10, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 14, padding: 14, gap: 2 },
  memberLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1 },
  memberNo: { color: colors.yellow, fontSize: 18, fontWeight: '800', letterSpacing: 1 },
});
