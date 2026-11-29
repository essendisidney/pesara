import { Body, Button, Card, Mark, Screen, Title } from '@/components/ui';
import { useAuth, type MemberStatus } from '@/lib/auth';
import { formatKenyanPhone } from '@/lib/phone';

const STATUS_TEXT: Record<MemberStatus, string> = {
  pending_kyc: 'Finish setting up your account to start using Pesara.',
  under_review: 'Thanks. We are checking your details and will SMS you when you are approved.',
  active: 'Your account is active.',
  suspended: 'Your account is on hold. Please contact Pesara support.',
  rejected: 'We could not approve your account. Please contact Pesara support.',
};

export default function Home() {
  const { profile, signOut } = useAuth();

  return (
    <Screen>
      <Mark size={44} />
      <Title>{profile?.full_name ? `Habari, ${profile.full_name.split(' ')[0]}` : 'Habari'}</Title>
      {profile && <Body muted>{formatKenyanPhone(profile.phone)}</Body>}
      <Card>
        <Body>{profile ? STATUS_TEXT[profile.status] : 'Loading your account…'}</Body>
        {profile?.role === 'admin' && <Body muted>You are signed in as an admin.</Body>}
      </Card>
      <Button label="Sign out" onPress={signOut} variant="ghost" />
    </Screen>
  );
}
