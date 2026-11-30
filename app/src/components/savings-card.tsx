import { useEffect, useState } from 'react';
import { Text } from 'react-native';

import { friendlyError } from '@/lib/errors';
import { formatKsh, shillingsToMinor } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

import { Body, Button, Card, ErrorText, Field, ListItem } from './ui';

type Position = { balance_minor: number; locked_minor: number; available_minor: number; pending_withdrawal_minor: number };

// The member's savings: what is held as security for an open order, and what she can withdraw.
export function SavingsCard({ memberId, balance, onChanged }: { memberId: string; balance: number; onChanged: () => void }) {
  const [pos, setPos] = useState<Position | null>(null);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc('savings_position', { p_member: memberId }).then(({ data }) => setPos((data as Position) ?? null));
  }, [memberId, balance]);

  const free = pos ? Math.max(pos.available_minor - pos.pending_withdrawal_minor, 0) : 0;

  async function ask() {
    setError(null);
    const amt = shillingsToMinor(amount || '0') ?? 0;
    if (amt <= 0) return setError('Enter the amount.');
    setBusy(true);
    const { error: e } = await supabase.rpc('request_savings_withdrawal', { p_member: memberId, p_amount_minor: amt });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setDone(`Asked for ${formatKsh(amt)}. Pesara sends it to your M-Pesa and you get an SMS.`);
    setAmount(''); setOpen(false);
    onChanged();
  }

  return (
    <Card>
      <ListItem icon="wallet-outline" tone="yellow" title={`Your savings: ${formatKsh(balance)}`} subtitle="Held for you by Pesara. Not Pesara's money." />
      {pos && pos.locked_minor > 0 && (
        <Body muted>{`${formatKsh(pos.locked_minor)} is held as security while your stock order is open. It is still yours and unlocks when you finish paying.`}</Body>
      )}
      {pos && pos.pending_withdrawal_minor > 0 && <Body muted>{`${formatKsh(pos.pending_withdrawal_minor)} withdrawal on its way.`}</Body>}
      {free > 0 && !open && <Button label={`Withdraw (up to ${formatKsh(free)})`} variant="ghost" onPress={() => setOpen(true)} />}
      {open && (
        <>
          <Field label="Amount to withdraw (KSh)" value={amount} onChangeText={setAmount} keyboardType="number-pad" />
          <Body muted>Keeping your savings raises how much stock you can order next time.</Body>
          <Button label="Send to my M-Pesa" onPress={ask} loading={busy} />
        </>
      )}
      {error && <ErrorText>{error}</ErrorText>}
      {done && <Text style={{ color: colors.good, fontWeight: '700' }}>{done}</Text>}
    </Card>
  );
}
