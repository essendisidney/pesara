// Finance: cancel an order that has not been paid out, and send back what the member paid for it.
// The deposit always goes back. The processing fee goes back when Pesara cancels; when the member
// changes her mind it is kept unless finance chooses otherwise. Registration is never refunded here.
import { useState } from 'react';

import { Body, Button, Card, ErrorText, Field, Heading, Row, Segmented } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';

type Reason = 'pesara' | 'member';

export function CancelRefundCard({ requestId, depositMinor, feeMinor, upfrontPaid, onDone }: {
  requestId: string; depositMinor: number; feeMinor: number; upfrontPaid: boolean; onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason>('pesara');
  const [fee, setFee] = useState<'yes' | 'no' | null>(null); // null: follow the reason
  const [ref, setRef] = useState('');
  const [from, setFrom] = useState<'kcb' | 'staff'>('kcb');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const refundFee = fee == null ? reason === 'pesara' : fee === 'yes';
  const total = upfrontPaid ? depositMinor + (refundFee ? feeMinor : 0) : 0;

  if (!open) return <Button label="Cancel this order" variant="ghost" icon="close-circle-outline" onPress={() => setOpen(true)} />;

  async function go() {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc('cancel_order_refund', {
      p_request: requestId, p_reason: reason, p_refund_fee: refundFee, p_reference: total > 0 ? ref : null, p_paid_from: total > 0 ? from : null, p_note: note || null,
    });
    setBusy(false);
    if (error) { setErr(friendlyError(error)); return; }
    onDone();
  }

  return (
    <Card>
      <Heading>Cancel this order</Heading>
      <Segmented<Reason> label="Who cancelled it?" value={reason} onChange={(v) => { setReason(v); setFee(null); }}
        options={[{ value: 'pesara', label: 'Pesara' }, { value: 'member', label: 'The member' }]} />
      {upfrontPaid ? (
        <>
          {feeMinor > 0 && (
            <Segmented<'yes' | 'no'> label="Refund the processing fee too?" value={refundFee ? 'yes' : 'no'} onChange={setFee}
              options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No, keep it' }]} />
          )}
          <Row label="Deposit back" value={formatKsh(depositMinor)} />
          {feeMinor > 0 && <Row label="Processing fee back" value={refundFee ? formatKsh(feeMinor) : 'Kept'} />}
          <Row label="Send to the member" value={formatKsh(total)} strong />
          <Body muted>Send the money from KCB to the member's M-Pesa first, then enter the code from the SMS.</Body>
          <Field label="Refund M-Pesa or bank code" value={ref} onChangeText={setRef} autoCapitalize="characters" maxLength={20} />
          <Segmented<'kcb' | 'staff'> label="Paid from" value={from} onChange={setFrom} options={[{ value: 'kcb', label: 'KCB' }, { value: 'staff', label: 'My M-Pesa' }]} />
        </>
      ) : (
        <Body muted>Nothing has been paid on this order, so there is nothing to send back.</Body>
      )}
      <Field label="Note (optional)" value={note} onChangeText={setNote} />
      {err && <ErrorText>{err}</ErrorText>}
      <Button label={total > 0 ? `Cancel and record ${formatKsh(total)} refund` : 'Cancel the order'} onPress={go} loading={busy}
        disabled={total > 0 && ref.trim().length < 6} />
      <Button label="Keep the order" variant="ghost" onPress={() => setOpen(false)} />
      <Body muted>The member gets an SMS saying the order is cancelled and what was sent back.</Body>
    </Card>
  );
}
