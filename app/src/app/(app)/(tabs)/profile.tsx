import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar, Card, ListItem, Pill, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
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
  const { forgetPinAndSignOut } = useLock();
  const [duka, setDuka] = useState<Duka | null>(null);

  useFocusEffect(useCallback(() => {
    if (!session) return;
    supabase.from('dukas').select('*').eq('owner_id', session.user.id).maybeSingle().then(({ data }) => setDuka(data as Duka | null));
  }, [session]));

  function signOut() {
    Alert.alert('Sign out?', 'Next time you will sign in with an SMS code and choose your PIN again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: forgetPinAndSignOut },
    ]);
  }

  function changePin() {
    Alert.alert('Change PIN', 'Confirm your phone with an SMS code, then choose a new PIN.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Continue', onPress: forgetPinAndSignOut },
    ]);
  }

  const s = profile ? STATUS[profile.status] : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 40 }}>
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
          <ListItem icon="call-outline" title="Call Pesara" subtitle="0722 210 711" onPress={() => Linking.openURL('tel:+254722210711')} />
          <ListItem icon="globe-outline" title="pesara.ke" onPress={() => Linking.openURL('https://pesara.ke')} />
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
