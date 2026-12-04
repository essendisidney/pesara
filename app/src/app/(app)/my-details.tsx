import { router } from 'expo-router';

import { OnboardingForm } from '@/components/onboarding-form';
import { ScrollScreen } from '@/components/ui';
import { TopChips, TopTitle } from '@/components/top';
import { View } from 'react-native';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { useT } from '@/lib/i18n';

// An approved member whose account was opened by hand finishes their ID number, photos and consent.
export default function MyDetails() {
  const { session, profile, refreshProfile } = useAuth();
  const t = useT();
  return (
    <ScrollScreen title={t('Finish your details')} top={<View style={{ gap: 14 }}>
      <TopTitle icon="id-card-outline" title={t('Almost there')} sub={t('Add your ID and a selfie. 3 minutes.')} />
      <TopChips items={[{ icon: 'card-outline', label: t('ID number') }, { icon: 'camera-outline', label: t('Selfie') }, { icon: 'checkmark-circle-outline', label: t('Agree') }]} />
    </View>}>
      <OnboardingForm
        client={supabase}
        uid={session!.user.id}
        initialName={profile?.full_name}
        mode="complete"
        onSubmitted={async () => { await refreshProfile(); router.replace('/'); }}
      />
    </ScrollScreen>
  );
}
