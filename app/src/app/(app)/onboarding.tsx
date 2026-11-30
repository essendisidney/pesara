import { router } from 'expo-router';

import { OnboardingForm } from '@/components/onboarding-form';
import { ScrollScreen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

export default function Onboarding() {
  const { session, profile, refreshProfile } = useAuth();
  return (
    <ScrollScreen title="Open your account">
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
