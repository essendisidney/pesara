// On the member's Home: their on-time streak towards half off the next processing fee, rewards waiting,
// and a one-tap "same again" when an order is (nearly) paid.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { SoftCard } from '@/components/premium';
import { ErrorText } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { formatKsh } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import type { StockRequest } from '@/lib/types';
import { colors, fonts } from '@/theme';

type Rewards = { streak: number; to_next: number; credits: { kind: 'streak' | 'referral'; percent: number; reason: string }[]; used: number; referred: number };

export function RewardsCard({ requests }: { requests: StockRequest[] }) {
  const t = useT();
  const [r, setR] = useState<Rewards | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => supabase.rpc('my_rewards').then(({ data }) => setR((data as Rewards) ?? null)), []);
  useEffect(() => { load(); }, [load]);

  const waiting = requests.some((x) => ['requested', 'offered', 'accepted'].includes(x.status));
  const again = waiting ? null : [...requests]
    .filter((x) => x.status === 'completed' || (['supplier_paid', 'delivered'].includes(x.status) && (x.paid_minor ?? 0) * 4 >= (x.sale_price_minor ?? 0) * 3 && (x.sale_price_minor ?? 0) > 0))
    .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))[0];

  async function restock() {
    if (!again) return;
    setBusy(true); setError(null);
    const { error: e } = await supabase.rpc('repeat_order', { p_request: again.id });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setMsg(t('Sent. Your officer will confirm the price with you, then Pesara pays the wholesaler.'));
  }

  if (!r) return null;
  const filled = r.streak % 8;
  const showStreak = r.streak > 0 || requests.some((x) => ['supplier_paid', 'delivered', 'completed'].includes(x.status));
  if (!showStreak && r.credits.length === 0 && !again) return null;

  return (
    <SoftCard style={{ gap: 12 }}>
      {showStreak && (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 17, color: colors.ink }}>{t('On-time streak')}</Text>
            <Text style={{ fontWeight: '800', color: colors.green }}>{t('{n} weeks', { n: r.streak })}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 5 }} accessibilityLabel={t('{n} of 8 weeks on time', { n: filled })}>
            {Array.from({ length: 8 }, (_, i) => (
              <View key={i} style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: i < filled ? '#FFB530' : colors.line }} />
            ))}
          </View>
          <Text style={{ color: colors.muted, fontSize: 13 }}>{t('Pay {n} more weeks on time and your next processing fee is half price.', { n: r.to_next })}</Text>
        </View>
      )}
      {r.credits.map((c, i) => (
        <View key={i} style={{ padding: 12, borderRadius: 14, backgroundColor: '#FFF3DA', gap: 2 }}>
          <Text style={{ fontWeight: '800', color: '#8A5A00' }}>{c.percent >= 100 ? t('Next processing fee: free') : t('Next processing fee: {p}% off', { p: c.percent })}</Text>
          <Text style={{ color: colors.ink, fontSize: 13 }}>{t(c.reason)}</Text>
        </View>
      ))}
      {r.used > 0 && <Text style={{ color: colors.muted, fontSize: 12.5 }}>{t('You have saved {amount} in fees so far.', { amount: formatKsh(r.used) })}</Text>}
      {again && !msg && (
        <Pressable onPress={restock} disabled={busy} accessibilityRole="button"
          style={({ pressed }) => ({ padding: 14, borderRadius: 16, backgroundColor: colors.green, opacity: pressed || busy ? 0.8 : 1, gap: 2 })}>
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>{busy ? t('Sending…') : t('Order the same stock again')}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12.5 }}>
            {t('{amount} from {who}, like {ref}', { amount: formatKsh(again.requested_total_minor ?? again.cost_minor ?? 0), who: again.supplier_name ?? t('your wholesaler'), ref: again.ref })}
          </Text>
        </Pressable>
      )}
      {msg && <Text style={{ color: colors.good, fontWeight: '700' }}>{msg}</Text>}
      {error && <ErrorText>{error}</ErrorText>}
      <Text style={{ color: colors.muted, fontSize: 12.5 }}>{t('Bring a duka owner to Pesara: when they repay their first order, your next fee is free. Give your officer their number.')}</Text>
    </SoftCard>
  );
}
