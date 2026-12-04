import { router } from 'expo-router';

import { OnboardingForm } from '@/components/onboarding-form';
import { ScrollScreen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { useT } from '@/lib/i18n';
import { TopChips, TopTitle } from '@/components/top';
import { View } from 'react-native';

export default function Onboarding() {
  const { session, profile, refreshProfile } = useAuth();
  const t = useT();
  return (
    <ScrollScreen title={t('Open your account')} top={<View style={{ gap: 14 }}>
      <TopTitle icon="sparkles-outline" title={t('Karibu Pesara')} sub={t('Stock for your shop. A fixed price. No interest.')} />
      <TopChips items={[{ icon: 'card-outline', label: t('ID number') }, { icon: 'camera-outline', label: t('Selfie') }, { icon: 'checkmark-circle-outline', label: t('Agree') }]} />
    </View>}>
      <OnboardingForm
        client={supabase}
        uid={session!.user.id}
        initialName={profile?.full_name}
        initialType={profile?.member_type}
        onSubmitted={async () => { await refreshProfile(); router.replace('/'); }}
      />
    </ScrollScreen>
  );
}
