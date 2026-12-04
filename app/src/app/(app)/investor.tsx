// Investor home: read-only. Their capital and profit, the pool, the stock book and default rates.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { InvestorDashboard } from '@/components/investor-dashboard';
import { Body, Button, Loading, ScrollScreen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { InvestorView, loadInvestorView } from '@/lib/investor';
import { formatDate, formatKsh } from '@/lib/money';
import { TopFigure, TopSkeleton, TopStats, shortKsh } from '@/components/top';
import { View } from 'react-native';

export default function InvestorHome() {
  const { profile, signOut } = useAuth();
  const [v, setV] = useState<InvestorView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const a = v?.account ?? null;
  const load = useCallback(() => loadInvestorView().then((d) => { setErr(null); setV(d); })
    .catch((e: { message?: string }) => setErr(friendlyError(e) ?? 'Could not load your figures.')), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <ScrollScreen title={profile?.full_name ? `Hello, ${profile.full_name.split(' ')[0]}` : 'Investor'} back={false} onRefresh={load}
      top={a ? <View style={{ gap: 14 }}>
        <TopFigure label="Your capital" value={formatKsh(a.capital_minor)} note={a.since ? `Since ${formatDate(a.since)}` : 'No money in yet'} />
        <TopStats items={[
          { label: 'Profit earned', value: shortKsh(Number(a.profit_minor)), lime: true },
          { label: 'Share of the book', value: a.portion_now == null ? '–' : `${(Number(a.portion_now) * 100).toFixed(1)}%` },
          { label: 'Return a year', value: a.annual_return_pct == null ? '–' : `${a.annual_return_pct}%` },
        ]} />
      </View> : !v && !err ? <TopSkeleton /> : undefined}>
      {err ? <Body muted>{err}</Body> : !v ? <Loading /> : <InvestorDashboard v={v} hideTop={!!a} />}
      <Body muted>Your capital funds Pesara stock orders under a Mudaraba agreement. Profit is shared only from what Pesara actually earns; it is not guaranteed, and write-offs come off capital in the same share.</Body>
      <Button label="Sign out" variant="ghost" icon="log-out-outline" onPress={signOut} />
    </ScrollScreen>
  );
}
