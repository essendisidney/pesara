import { ComplaintsPanel } from '@/components/complaints';
import { ScrollScreen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';

export default function OfficerComplaints() {
  const { profile } = useAuth();
  const t = useT();
  const staff = profile?.role === 'admin' || profile?.role === 'operations';
  return (
    <ScrollScreen title={t('Complaints')}>
      <ComplaintsPanel mode="staff" resolve={staff} />
    </ScrollScreen>
  );
}
