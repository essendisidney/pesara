import { useEffect, useState } from 'react';
import { Text } from 'react-native';

import { friendlyError } from '@/lib/errors';
import { formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

import { Body, Button, Card, ErrorText, ListItem } from './ui';
import { useT } from '@/lib/i18n';

type Position = { balance_minor: number; pending_withdrawal_minor: number };

// A member's savings with Pesara, and taking them out to M-Pesa.
export function SavingsCard({ memberId, balance, onChanged }: { memberId: string; balance: number; onChanged: () => void }) {
  const t = useT();
  const [pos, setPos] = useState<Position | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc('savings_position', { p_member: memberId }).then(({ data }) => setPos((data as Position) ?? null));
  }, [memberId, balance]);

  const refundable = pos ? Math.max(pos.balance_minor - pos.pending_withdrawal_minor, 0) : 0;

  async function refund() {
    setError(null);
    setBusy(true);
    const { error: e } = await supabase.rpc('request_savings_withdrawal', { p_member: memberId, p_amount_minor: refundable });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    onChanged();
  }

  return (
    <Card>
      <ListItem icon="wallet-outline" tone="yellow" title={t('Your savings: {amount}', { amount: formatKsh(balance) })}
        subtitle={t('Add to it through your field officer. You can take it out to M-Pesa any time.')} />
      {pos && pos.pending_withdrawal_minor > 0 && (
        <Body muted>{t('{amount} is on its way to your M-Pesa.', { amount: formatKsh(pos.pending_withdrawal_minor) })}</Body>
      )}
      {refundable > 0 && <Button label={t('Withdraw {amount} to my M-Pesa', { amount: formatKsh(refundable) })} variant="ghost" onPress={refund} loading={busy} />}
      {error && <ErrorText>{error}</ErrorText>}
      {pos && refundable === 0 && pos.pending_withdrawal_minor > 0 && <Text style={{ color: colors.good, fontWeight: '700' }}>{t('Asked. You get an SMS when it is sent.')}</Text>}
    </Card>
  );
}
