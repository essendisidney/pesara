import { ComplaintsPanel } from '@/components/complaints';
import { Body, ScrollScreen } from '@/components/ui';
import { useT } from '@/lib/i18n';

export default function Help() {
  const t = useT();
  return (
    <ScrollScreen title={t('Help')}>
      <Body muted>{t('Tell Pesara about a problem with a payment, your officer, an order, fees or messages. We will call you back.')}</Body>
      <ComplaintsPanel mode="member" />
    </ScrollScreen>
  );
}
