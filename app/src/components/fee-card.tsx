import { useEffect, useState } from 'react';

import { PayToBank } from '@/components/pay-to-bank';
import { confirmAction } from '@/lib/confirm';
import { friendlyError } from '@/lib/errors';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { Body, Button, Card, ErrorText, Heading, Pill, Row } from '@/components/ui';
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
  const { session } = useAuth();
  // The member can choose to pay the upfront from her own savings. Only she can, never an officer.
  const own = !client && fee.kind === 'upfront' && session?.user.id === fee.member_id;
  const [savings, setSavings] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!own || !due) return;
    supabase.rpc('savings_position', { p_member: fee.member_id }).then(({ data }) => {
      const p = data as { balance_minor: number; pending_withdrawal_minor: number } | null;
      setSavings(p ? Number(p.balance_minor) - Number(p.pending_withdrawal_minor) : 0);
    });
  }, [own, due, fee.member_id]);
  const fromSavings = () => confirmAction(t('Pay from your savings?'),
    t('{amount} comes out of your savings of {savings}.', { amount: formatKsh(fee.amount_minor), savings: formatKsh(savings) }), t('Pay'), async () => {
      setBusy(true); setErr(null);
      const { error } = await supabase.rpc('pay_upfront_from_savings', { p_fee: fee.id });
      setBusy(false);
      if (error) return setErr(friendlyError(error));
      await onPaid();
    });

  return (
    <Card style={due ? { borderWidth: 2, borderColor: colors.yellow } : undefined}>
      <Heading>{t(TITLE[fee.kind])}</Heading>
      {due && intro && <Body muted>{intro}</Body>}
      {fee.breakdown.map((b, i) => <Row key={i} label={t(b.label)} value={formatKsh(b.amount_minor)} />)}
      <Row label={due ? t('To pay now') : t('Total')} value={formatKsh(fee.amount_minor)} strong />
      {due && own && savings >= fee.amount_minor && (
        <Button label={t('Pay {amount} from my savings', { amount: formatKsh(fee.amount_minor) })} icon="wallet-outline" variant="ghost" loading={busy} onPress={fromSavings} />
      )}
      {err && <ErrorText>{err}</ErrorText>}
      {due ? (
        <PayToBank target={{ fee_id: fee.id }} amountMinor={fee.amount_minor} fixedAmount client={client} onSubmitted={onPaid} />
      ) : (
        <Pill label={fee.status === 'paid' ? `${t('Paid {date}', { date: formatDate(fee.paid_at) })}${fee.reference ? ` · ${fee.reference}` : ''}` : t('Waived')} tone="good" />
      )}
    </Card>
  );
}

// Everything a member owes in fees, as one amount and one M-Pesa payment.
export function AllFeesCard({ fees, onPaid }: { fees: MemberFee[]; onPaid: () => void | Promise<void> }) {
  const t = useT();
  const total = fees.reduce((a, f) => a + f.amount_minor, 0);
  return (
    <Card style={{ borderWidth: 2, borderColor: colors.yellow }}>
      <Heading>{t('Pay now')}</Heading>
      <Body muted>{t('One M-Pesa payment covers all of this. No penalty is ever added.')}</Body>
      {fees.map((f) => <Row key={f.id} label={t(TITLE[f.kind])} value={formatKsh(f.amount_minor)} />)}
      <Row label={t('To pay now')} value={formatKsh(total)} strong />
      <PayToBank target={{ fee_ids: fees.map((f) => f.id) }} amountMinor={total} fixedAmount onSubmitted={onPaid} />
    </Card>
  );
}
