// Admin: Sadaqah members have given (held in its own account, 2700) and paying it out to a named recipient.
import { useCallback, useEffect, useState } from 'react';
import { Text } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Row } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { friendlyError } from '@/lib/errors';
import { formatDate, formatKsh, shillingsToMinor } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type S = { given_minor: number; givers: number; this_month_minor: number; paid_out_minor: number;
  payouts: { recipient: string; amount_minor: number; reference: string; paid_at: string }[] | null };

export function SadaqahAdmin() {
  const [s, setS] = useState<S | null>(null);
  const [who, setWho] = useState('');
  const [amount, setAmount] = useState('');
  const [ref, setRef] = useState('');
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => supabase.rpc('sadaqah_summary').then(({ data }) => setS(data as S)), []);
  useEffect(() => { load(); }, [load]);
  if (!s) return null;
  const held = Number(s.given_minor) - Number(s.paid_out_minor);

  function pay() {
    setError(null);
    const minor = shillingsToMinor(amount || '0') ?? 0;
    if (minor <= 0) return setError('Enter the amount in shillings.');
    confirmAction('Pay out Sadaqah?', `${formatKsh(minor)} to ${who.trim()}, M-Pesa or bank code ${ref.trim().toUpperCase()}. This is recorded in the books and cannot be undone.`, 'Record payout', async () => {
      const { error: e } = await supabase.rpc('record_sadaqah_payout', { p_recipient: who, p_amount_minor: minor, p_reference: ref, p_note: null });
      if (e) return setError(friendlyError(e));
      setWho(''); setAmount(''); setRef(''); load();
    });
  }

  return (
    <Card>
      <Heading>Sadaqah</Heading>
      <Row label="Given by members" value={formatKsh(s.given_minor)} />
      <Row label="This month" value={formatKsh(s.this_month_minor)} />
      <Row label="Held, not yet given out" value={formatKsh(held)} strong />
      {(s.payouts ?? []).map((p) => <Row key={p.reference} label={`${formatDate(p.paid_at)} · ${p.recipient}`} value={formatKsh(p.amount_minor)} />)}
      {held > 0 ? (
        <>
          <Body muted>Pay it out from the KCB account, then record it here with the payment code.</Body>
          <Field label="Given to (masjid, madrasa, family)" value={who} onChangeText={setWho} />
          <Field label="Amount (KSh)" value={amount} onChangeText={setAmount} keyboardType="number-pad" />
          <Field label="M-Pesa or bank code" value={ref} onChangeText={setRef} autoCapitalize="characters" />
          {error && <ErrorText>{error}</ErrorText>}
          <Button label="Record payout" variant="accent" onPress={pay} disabled={!who.trim() || !amount || !ref.trim()} />
        </>
      ) : <Text style={{ color: colors.muted }}>Nothing held right now. Officers add round-ups on the Collect screen.</Text>}
    </Card>
  );
}
