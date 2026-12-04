import { ComplaintsPanel } from '@/components/complaints';
import { ScrollScreen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { TopTitle } from '@/components/top';

export default function OfficerComplaints() {
  const { profile } = useAuth();
  const t = useT();
  const staff = profile?.role === 'admin' || profile?.role === 'operations';
  return (
    <ScrollScreen title={t('Complaints')} top={<TopTitle icon="chatbubbles-outline" title={t('Solve it the same day')} sub={t('Call the client, fix it, then mark it done.')} />}>
      <ComplaintsPanel mode="staff" resolve={staff} />
    </ScrollScreen>
  );
}
