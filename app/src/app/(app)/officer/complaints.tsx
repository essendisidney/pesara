import { ComplaintsPanel } from '@/components/complaints';
import { ScrollScreen } from '@/components/ui';
import { useAuth } from '@/lib/auth';

export default function OfficerComplaints() {
  const { profile } = useAuth();
  const staff = profile?.role === 'admin' || profile?.role === 'operations';
  return (
    <ScrollScreen title="Complaints">
      <ComplaintsPanel mode="staff" resolve={staff} />
    </ScrollScreen>
  );
}
