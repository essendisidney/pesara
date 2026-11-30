import { Text } from 'react-native';

import { Body, Button, Card, ErrorText, Heading, Pill, Row } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { formatDate, formatKsh } from '@/lib/money';
import { useMpesaPay } from '@/lib/mpesa';
import { formatKenyanPhone } from '@/lib/phone';
import type { Client } from '@/lib/supabase';
import type { MemberFee } from '@/lib/types';
import { colors } from '@/theme';

const TITLE = { registration: 'Starter Pack', upfront: 'Upfront payment' } as const;

// Shows what a fee is made of and lets the member pay it in one M-Pesa request.
export function FeeCard({ fee, intro, onPaid, client, phone }: {
  fee: MemberFee; intro?: string; onPaid: () => void | Promise<void>; client?: Client; phone?: string;
}) {
  const { profile } = useAuth();
  const { pay, busy, message, error } = useMpesaPay(onPaid, client);
  const payPhone = phone ?? profile?.phone;
  const due = fee.status === 'due';

  return (
    <Card style={due ? { borderWidth: 2, borderColor: colors.yellow } : undefined}>
      <Heading>{TITLE[fee.kind]}</Heading>
      {due && intro && <Body muted>{intro}</Body>}
      {fee.breakdown.map((b, i) => <Row key={i} label={b.label} value={formatKsh(b.amount_minor)} />)}
      <Row label={due ? 'To pay now' : 'Total'} value={formatKsh(fee.amount_minor)} strong />
      {due ? (
        <>
          <Body muted>We will send a payment request to {payPhone ? formatKenyanPhone(payPhone) : 'your phone'}.</Body>
          {message && <Text style={{ color: colors.good, fontWeight: '700' }}>{message}</Text>}
          {error && <ErrorText>{error}</ErrorText>}
          <Button label={`Pay ${formatKsh(fee.amount_minor)} with M-Pesa`} variant="accent" icon="phone-portrait-outline"
            onPress={() => pay({ fee_id: fee.id })} loading={busy} disabled={busy} />
        </>
      ) : (
        <Pill label={fee.status === 'paid' ? `Paid ${formatDate(fee.paid_at)}${fee.reference ? ` · ${fee.reference}` : ''}` : 'Waived'} tone="good" />
      )}
    </Card>
  );
}
