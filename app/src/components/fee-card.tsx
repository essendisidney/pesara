import { PayToBank } from '@/components/pay-to-bank';
import { Body, Card, Heading, Pill, Row } from '@/components/ui';
import { formatDate, formatKsh } from '@/lib/money';
import type { Client } from '@/lib/supabase';
import type { MemberFee } from '@/lib/types';
import { colors } from '@/theme';
import { useT } from '@/lib/i18n';

const TITLE = { registration: 'Registration', upfront: 'Upfront payment', passbook: 'Passbook', group_book: 'Group Book', maintenance: 'Monthly maintenance' } as const;

// Shows what a fee is made of and how to pay it by M-Pesa into Pesara's KCB account.
export function FeeCard({ fee, intro, onPaid, client }: {
  fee: MemberFee; intro?: string; onPaid: () => void | Promise<void>; client?: Client; phone?: string;
}) {
  const t = useT();
  const due = fee.status === 'due';

  return (
    <Card style={due ? { borderWidth: 2, borderColor: colors.yellow } : undefined}>
      <Heading>{t(TITLE[fee.kind])}</Heading>
      {due && intro && <Body muted>{intro}</Body>}
      {fee.breakdown.map((b, i) => <Row key={i} label={t(b.label)} value={formatKsh(b.amount_minor)} />)}
      <Row label={due ? t('To pay now') : t('Total')} value={formatKsh(fee.amount_minor)} strong />
      {due ? (
        <PayToBank target={{ fee_id: fee.id }} amountMinor={fee.amount_minor} fixedAmount client={client} onSubmitted={onPaid} />
      ) : (
        <Pill label={fee.status === 'paid' ? `${t('Paid {date}', { date: formatDate(fee.paid_at) })}${fee.reference ? ` · ${fee.reference}` : ''}` : t('Waived')} tone="good" />
      )}
    </Card>
  );
}
