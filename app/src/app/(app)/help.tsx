import { ComplaintsPanel } from '@/components/complaints';
import { Body, ScrollScreen } from '@/components/ui';
import { useT } from '@/lib/i18n';

export default function Help() {
  const t = useT();
  return (
    <ScrollScreen title={t('Help')}>
      <Body muted>{t('Tell us the problem. We will call you back.')}</Body>
      <ComplaintsPanel mode="member" />
    </ScrollScreen>
  );
}
