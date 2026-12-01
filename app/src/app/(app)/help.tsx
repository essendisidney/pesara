import { ComplaintsPanel } from '@/components/complaints';
import { Body, ScrollScreen } from '@/components/ui';

export default function Help() {
  return (
    <ScrollScreen title="Help">
      <Body muted>Tell Pesara about a problem with a payment, your officer, an order, fees or messages. We will call you back.</Body>
      <ComplaintsPanel mode="member" />
    </ScrollScreen>
  );
}
