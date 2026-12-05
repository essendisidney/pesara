// Pay an order: a big amount on lime with a keypad, one-tap "this week" and "all left",
// then M-Pesa on the phone (when online pay is on) or the Paybill steps with the M-Pesa code.
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PaidScreen } from '@/components/fx';
import { PayToBank } from '@/components/pay-to-bank';
import { H, shillings } from '@/components/premium';
import { useT } from '@/lib/i18n';
import { useMpesaPay } from '@/lib/mpesa';
import { todayIso } from '@/lib/money';
import { nextPaymentMinor } from '@/lib/schedule';
import { supabase } from '@/lib/supabase';
import type { Instalment, StockRequest } from '@/lib/types';
import { colors, fonts } from '@/theme';

const INK = '#0C3D38';
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'del'];

export default function PayNow() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const [req, setReq] = useState<StockRequest | null>(null);
  const [inst, setInst] = useState<Instalment[]>([]);
  const [online, setOnline] = useState(false);
  const [v, setV] = useState('');
  const [sheet, setSheet] = useState(false);
  const [paid, setPaid] = useState<number | null>(null);

  const load = useCallback(async () => {
    const [{ data: r }, { data: i }, { data: s }] = await Promise.all([
      supabase.from('stock_requests').select('*').eq('id', id).single(),
      supabase.from('stock_instalments').select('*').eq('request_id', id).order('seq'),
      supabase.from('payment_settings').select('online_pay').single(),
    ]);
    setReq(r as StockRequest);
    setInst((i as Instalment[]) ?? []);
    setOnline(!!(s as { online_pay?: boolean } | null)?.online_pay);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const left = req?.sale_price_minor != null ? Math.max(0, req.sale_price_minor - req.paid_minor) : 0;
  const week = Math.min(left, nextPaymentMinor(inst, todayIso()) || left);
  useEffect(() => { if (week && !v) setV(String(Math.round(week / 100))); }, [week]); // eslint-disable-line react-hooks/exhaustive-deps

  const amount = Math.min(Number(v || '0') * 100, left);
  const mpesa = useMpesaPay(async () => { await load(); });
  useEffect(() => { if (mpesa.message === 'Payment received. Asante!') setPaid(amount); }, [mpesa.message]); // eslint-disable-line react-hooks/exhaustive-deps

  const press = (k: string) => {
    if (k === 'del') return setV((x) => x.slice(0, -1));
    setV((x) => {
      const n = (x === '0' ? '' : x) + k;
      return Number(n) * 100 > left ? String(Math.round(left / 100)) : n.slice(0, 7);
    });
  };
  const go = () => {
    if (!(amount > 0)) return;
    if (online) mpesa.pay({ stock_request_id: id, amount_minor: amount });
    else setSheet(true);
  };

  if (paid != null && req) {
    const after = Math.max(0, left - paid);
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: H.bg }}>
        <PaidScreen amountMinor={paid} rows={[{ label: t('Order'), value: req.ref }, { label: t('Left to pay'), value: `KSh ${shillings(after)}` }]}
          note={t('Paying on time raises how much stock you can order next time.')} onDone={() => router.back()} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: H.gold }}>
      <View style={{ flex: 1, paddingHorizontal: 22, paddingTop: 8, paddingBottom: 20 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('Close')} onPress={() => router.back()} hitSlop={6}
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(12,61,56,0.10)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="close" size={24} color={INK} />
          </Pressable>
          <Text style={{ fontSize: 15, fontWeight: '700', color: INK }}>{t('Pay Pesara')}</Text>
          <View style={{ width: 44 }} />
        </View>

        {!req ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={INK} /></View> : (
          <>
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 }}>
              <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.figure, fontSize: 68, color: INK, letterSpacing: -2, fontVariant: ['tabular-nums'] }}>
                {`KSh ${Number(v || '0').toLocaleString('en-KE')}`}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                {week > 0 && week < left && (
                  <Pressable accessibilityRole="button" onPress={() => setV(String(Math.round(week / 100)))}
                    style={{ borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: amount === week ? INK : 'rgba(12,61,56,0.10)' }}>
                    <Text style={{ fontWeight: '700', color: amount === week ? H.gold : INK }}>{t('This week {amount}', { amount: shillings(week) })}</Text>
                  </Pressable>
                )}
                <Pressable accessibilityRole="button" onPress={() => setV(String(Math.round(left / 100)))}
                  style={{ borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: amount === left ? INK : 'rgba(12,61,56,0.10)' }}>
                  <Text style={{ fontWeight: '700', color: amount === left ? H.gold : INK }}>{t('All left {amount}', { amount: shillings(left) })}</Text>
                </Pressable>
              </View>
              <Text style={{ fontSize: 14, color: INK, opacity: 0.8 }}>{req.ref}</Text>
              {(mpesa.message || mpesa.error) && (
                <Text style={{ fontSize: 15, fontWeight: '700', color: mpesa.error ? colors.danger : INK, textAlign: 'center' }}>{t(mpesa.error ?? mpesa.message ?? '')}</Text>
              )}
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 14 }}>
              {KEYS.map((k) => (
                <Pressable key={k} accessibilityRole="button" accessibilityLabel={k === 'del' ? t('Delete') : k} onPress={() => press(k)}
                  style={({ pressed }) => ({ width: '33.33%', height: 62, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: pressed ? 'rgba(12,61,56,0.10)' : 'transparent' })}>
                  {k === 'del' ? <Ionicons name="backspace-outline" size={28} color={INK} />
                    : <Text style={{ fontFamily: fonts.figure, fontSize: 30, color: INK }}>{k}</Text>}
                </Pressable>
              ))}
            </View>

            <Pressable accessibilityRole="button" onPress={go} disabled={!(amount > 0) || mpesa.busy}
              style={({ pressed }) => ({ height: 60, borderRadius: 30, backgroundColor: INK, alignItems: 'center', justifyContent: 'center', opacity: !(amount > 0) ? 0.5 : pressed ? 0.92 : 1 })}>
              {mpesa.busy ? <ActivityIndicator color={H.gold} /> : <Text style={{ color: H.gold, fontSize: 18, fontWeight: '800' }}>{t('Pay KSh {amount}', { amount: shillings(amount) })}</Text>}
            </Pressable>
            <Text style={{ textAlign: 'center', fontSize: 13, color: INK, opacity: 0.8, marginTop: 10 }}>
              {online ? t('You confirm with your M-Pesa PIN on your phone') : t('Next: pay on M-Pesa, then enter the M-Pesa code')}
            </Text>
          </>
        )}
      </View>

      <Modal visible={sheet} animationType="slide" transparent onRequestClose={() => setSheet(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: colors.paper, borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: '88%' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 18, paddingBottom: 6 }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: colors.ink }}>{t('Pay KSh {amount}', { amount: shillings(amount) })}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t('Close')} onPress={() => setSheet(false)} hitSlop={8}>
                <Ionicons name="close" size={24} color={colors.ink} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ padding: 18, paddingTop: 6, paddingBottom: 36 }}>
              {req && <PayToBank target={{ request_id: req.id }} amountMinor={amount} fixedAmount onSubmitted={async () => { await load(); }} />}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
