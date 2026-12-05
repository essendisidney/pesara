import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';

import { ReceiptsCard } from '@/components/order-extras';
import { Body, Button, Card, ErrorText, Heading, Loading, Row, ScrollScreen } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { formatDate, formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { plain } from '@/lib/words';

type Proof = {
  ref: string; status: string; plan: string | null; items: { name: string; qty: number; unit_cost_minor: number }[] | null;
  member: { name: string | null; member_no: string | null; phone: string }; officer: string | null;
  supplier: { name: string | null; pays_via: string | null; payout_ref: string | null; paid_at: string | null };
  money: { cost_minor: number; deposit_minor: number; markup_minor: number; sale_price_minor: number; processing_fee_minor: number; paid_minor: number; owed_minor: number };
  dates: Record<string, string | null>;
  contracts: { kind: string; status: string; signed_at: string | null; version: string }[];
  payments: { amount_minor: number; method: string; reference: string; received_at: string }[];
  schedule: { seq: number; due_date: string; amount_minor: number; paid_minor: number; paid_at: string | null }[];
  checks: { signed: boolean; receipt: boolean; paid_out_to_wholesaler: boolean; schedule_adds_up: boolean };
  generated_at: string;
};

const Check = ({ ok, label }: { ok: boolean; label: string }) => (
  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
    <Text style={{ fontWeight: '900', color: ok ? colors.good : colors.danger }}>{ok ? '✓' : '✗'}</Text>
    <Text style={{ color: colors.ink }}>{label}</Text>
  </View>
);

// One page that shows an order was a real stock sale: for the Shariah board, auditors and investors.
export default function OrderProof() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [p, setP] = useState<Proof | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    supabase.rpc('order_proof', { p_request: id }).then(({ data, error: e }) => (e ? setError(friendlyError(e)) : setP(data as Proof)));
  }, [id]);

  if (error) return <ScrollScreen title="Proof for audit"><ErrorText>{error}</ErrorText></ScrollScreen>;
  if (!p) return <ScrollScreen title="Proof for audit"><Loading /></ScrollScreen>;
  const d = (x: string | null | undefined) => (x ? formatDate(x) : '—');
  return (
    <ScrollScreen title={`Proof for audit · ${p.ref}`}>
      <Card>
        <Heading>Checks</Heading>
        <Check ok={p.checks.paid_out_to_wholesaler} label="Pesara paid the wholesaler directly (payout code on file)" />
        <Check ok={p.checks.receipt} label="Wholesaler receipt on file" />
        <Check ok={p.checks.signed} label="Murabaha agreement signed by the member" />
        <Check ok={p.checks.schedule_adds_up} label="Weekly payments add up to the agreed sale price" />
      </Card>
      <Card>
        <Heading>Sale</Heading>
        <Row label="Member" value={`${p.member.name ?? formatKenyanPhone(p.member.phone)}${p.member.member_no ? ` · ${p.member.member_no}` : ''}`} />
        {p.officer && <Row label="Field officer" value={p.officer} />}
        <Row label="Wholesaler" value={p.supplier.name ?? '—'} />
        <Row label="Paid to wholesaler" value={`${p.supplier.payout_ref ?? '—'} · ${d(p.supplier.paid_at)}`} />
        <Row label="Stock cost (Pesara bought)" value={formatKsh(p.money.cost_minor)} strong />
        <Row label="Deposit" value={formatKsh(p.money.deposit_minor)} />
        <Row label="Markup (fixed on day one)" value={formatKsh(p.money.markup_minor)} />
        <Row label="Sale price to member" value={formatKsh(p.money.sale_price_minor)} strong />
        <Row label="Processing fee" value={formatKsh(p.money.processing_fee_minor)} />
        <Row label="Paid so far / still owed" value={`${formatKsh(p.money.paid_minor)} / ${formatKsh(p.money.owed_minor)}`} />
        {(p.items ?? []).map((x, i) => <Row key={i} label={`${x.qty} × ${x.name}`} value={formatKsh(x.qty * x.unit_cost_minor)} />)}
      </Card>
      <Card>
        <Heading>Dates</Heading>
        {Object.entries(p.dates).map(([k, v]) => <Row key={k} label={plain(k)} value={d(v)} />)}
      </Card>
      <Card>
        <Heading>Agreements</Heading>
        {p.contracts.length === 0 && <Body muted>No agreement prepared yet.</Body>}
        {p.contracts.map((c, i) => <Row key={i} label={`${plain(c.kind)} (${c.version})`} value={c.status === 'signed' ? `Signed ${d(c.signed_at)}` : plain(c.status)} />)}
      </Card>
      <Card>
        <Heading>Weekly payments</Heading>
        {p.schedule.map((x) => (
          <Row key={x.seq} label={`${x.seq}. due ${d(x.due_date)}`} value={`${formatKsh(x.paid_minor)} of ${formatKsh(x.amount_minor)}${x.paid_at ? ` · ${d(x.paid_at)}` : ''}`} />
        ))}
      </Card>
      <Card>
        <Heading>Money received</Heading>
        {p.payments.length === 0 && <Body muted>Nothing received yet.</Body>}
        {p.payments.map((x) => <Row key={x.reference} label={`${d(x.received_at)} · ${x.reference} · ${plain(x.method)}`} value={formatKsh(x.amount_minor)} />)}
      </Card>
      <ReceiptsCard requestId={id} />
      <Body muted>{`Made ${new Date(p.generated_at).toLocaleString()} from Pesara's books.`}</Body>
      {Platform.OS === 'web' && <Button label="Print or save as PDF" icon="print-outline" onPress={() => window.print()} />}
    </ScrollScreen>
  );
}
