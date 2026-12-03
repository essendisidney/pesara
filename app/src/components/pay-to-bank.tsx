import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Body, Button, ErrorText, Field, Pill } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { formatDate, formatKsh, shillingsToMinor } from '@/lib/money';
import { supabase as defaultClient, type Client } from '@/lib/supabase';
import { colors } from '@/theme';
import { useT } from '@/lib/i18n';
import { PAYBILL, PAY_ACCOUNT } from '@/lib/pay-to';
import { useMpesaPay } from '@/lib/mpesa';
import { router } from 'expo-router';

type Settings = { paybill: string; account_no: string | null; account_name: string; online_pay?: boolean };
type Claim = { id: string; amount_minor: number; mpesa_ref: string; status: 'pending' | 'confirmed' | 'rejected'; submitted_at: string; review_note: string | null };
type Target = { fee_id: string } | { request_id: string } | { fee_ids: string[] };

// Members pay by M-Pesa into Pesara's KCB account, then enter the M-Pesa code so Pesara can match it.
export function PayToBank({ target, amountMinor, fixedAmount, client = defaultClient, onSubmitted }: {
  target: Target; amountMinor: number; fixedAmount?: boolean; client?: Client; onSubmitted?: () => void | Promise<void>;
}) {
  const t = useT();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [amount, setAmount] = useState(String(amountMinor / 100));
  const [ref, setRef] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const feeIds = 'fee_ids' in target ? target.fee_ids : null;
  const feeId = 'fee_id' in target ? target.fee_id : feeIds ? feeIds[0] : null;
  const requestId = 'request_id' in target ? target.request_id : null;

  const load = useCallback(async () => {
    const [{ data: s }, { data: c }] = await Promise.all([
      client.from('payment_settings').select('paybill, account_no, account_name, online_pay').single(),
      feeId
        ? client.from('payment_claims').select('*').eq('fee_id', feeId).order('submitted_at', { ascending: false }).limit(5)
        : client.from('payment_claims').select('*').eq('request_id', requestId!).order('submitted_at', { ascending: false }).limit(5),
    ]);
    setSettings(s as Settings);
    setClaims((c as Claim[]) ?? []);
  }, [client, feeId, requestId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setAmount(String(amountMinor / 100)); }, [amountMinor]);

  async function submit() {
    setError(null);
    const a = fixedAmount ? amountMinor : shillingsToMinor(amount);
    if (!a || a <= 0) return setError(t('Enter the amount you paid.'));
    const code = ref.replace(/\s/g, '').toUpperCase();
    if (!/^[A-Z0-9]{10}$/.test(code)) return setError(t('The M-Pesa code has 10 letters and numbers, e.g. UKU754JAHB.'));
    setBusy(true);
    const { error: e } = feeIds
      ? await client.rpc('submit_fees_claim', { p_fees: feeIds, p_amount_minor: a, p_ref: code })
      : await client.rpc('submit_payment_claim', { p_fee: feeId, p_request: requestId, p_amount_minor: a, p_ref: code });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setRef('');
    await load();
    await onSubmitted?.();
  }

  const pending = claims.find((c) => c.status === 'pending');
  const mpesa = useMpesaPay(async () => { await load(); await onSubmitted?.(); }, client);
  const payNow = () => {
    const a = fixedAmount ? amountMinor : shillingsToMinor(amount);
    if (!a || a <= 0) return setError(t('Enter the amount you want to pay.'));
    return mpesa.pay(feeId ? { fee_id: feeId } : { stock_request_id: requestId!, amount_minor: a });
  };
  const step = (n: number, text: string) => (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <Text style={{ fontWeight: '800', color: colors.green, width: 18 }}>{n}.</Text>
      <Text style={{ flex: 1, color: colors.ink, fontSize: 15 }}>{text}</Text>
    </View>
  );

  return (
    <View style={{ gap: 10 }}>
      {claims.map((c) => (
        <Pill key={c.id}
          label={c.status === 'pending' ? `${formatKsh(c.amount_minor)} · ${c.mpesa_ref} · ${t('waiting for Pesara to confirm')}`
            : c.status === 'confirmed' ? `${formatKsh(c.amount_minor)} · ${c.mpesa_ref} · ${t('confirmed {date}', { date: formatDate(c.submitted_at) })}`
            : t('{ref} not accepted: {why}', { ref: c.mpesa_ref, why: c.review_note ?? t('check the code and try again') })}
          tone={c.status === 'pending' ? 'warn' : c.status === 'confirmed' ? 'good' : 'bad'} />
      ))}
      {!pending && settings?.online_pay && (
        <View style={{ gap: 8 }}>
          {!fixedAmount && <Field label={t('Amount to pay (KSh)')} value={amount} onChangeText={setAmount} keyboardType="number-pad" />}
          <Button label={t('Pay now with M-Pesa')} icon="phone-portrait-outline" onPress={payNow} loading={mpesa.busy} />
          {mpesa.message && <Body>{t(mpesa.message)}</Body>}
          {mpesa.error && <ErrorText>{t(mpesa.error)}</ErrorText>}
          <Body muted>{t('We send a prompt to your phone. Enter your M-Pesa PIN and the payment is recorded at once. Or pay by Paybill below.')}</Body>
        </View>
      )}
      {!pending && (
        <>
          <View style={{ backgroundColor: colors.yellowSoft, borderRadius: 12, padding: 12, gap: 6 }}>
            <Text style={{ fontWeight: '800', color: colors.ink }}>{t('Pay with M-Pesa')}</Text>
            {step(1, t('Open M-Pesa, then Lipa na M-Pesa, then Pay Bill'))}
            {step(2, t('Business number: {n}', { n: settings?.paybill ?? PAYBILL }))}
            {step(3, t('Account number: {n}', { n: settings?.account_no ?? PAY_ACCOUNT }))}
            {step(4, t('Amount: {a}', { a: fixedAmount ? formatKsh(amountMinor) : t('the amount you want to pay') }))}
            {step(5, t('Check the name says {name}, then enter your PIN', { name: settings?.account_name ?? 'PESARA LIMITED' }))}
          </View>
          <Button label={t('See the payment sign')} variant="ghost" icon="image-outline" onPress={() => router.push('/pay')} />
          {!fixedAmount && <Field label={t('Amount you paid (KSh)')} value={amount} onChangeText={setAmount} keyboardType="number-pad" />}
          <Field label={t('M-Pesa code from your SMS')} value={ref} onChangeText={setRef} autoCapitalize="characters" placeholder={t('e.g. UKU754JAHB')} maxLength={12} />
          <Body muted>{t('Pesara checks the payment, usually the same day, and it then shows on your statement.')}</Body>
          {error && <ErrorText>{error}</ErrorText>}
          <Button label={t('I have paid')} variant="accent" icon="checkmark-circle-outline" onPress={submit} loading={busy} />
        </>
      )}
    </View>
  );
}
