import { router } from 'expo-router';

import { OnboardingForm } from '@/components/onboarding-form';
import { Body, ScrollScreen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { useT } from '@/lib/i18n';

// An approved member whose account was opened by hand finishes their ID number, photos and consent.
export default function MyDetails() {
  const { session, profile, refreshProfile } = useAuth();
  const t = useT();
  return (
    <ScrollScreen title={t('Finish your details')}>
      <Body muted>{t('Add your ID and a selfie. 3 minutes.')}</Body>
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
