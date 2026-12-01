// Investor home: read-only. Their capital and profit, the pool, the stock book and default rates.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { InvestorDashboard } from '@/components/investor-dashboard';
import { Body, Button, Loading, ScrollScreen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { InvestorView, loadInvestorView } from '@/lib/investor';

export default function InvestorHome() {
  const { profile, signOut } = useAuth();
  const [v, setV] = useState<InvestorView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => loadInvestorView().then((d) => { setErr(null); setV(d); })
    .catch((e: { message?: string }) => setErr(friendlyError(e) ?? 'Could not load your figures.')), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <ScrollScreen title={profile?.full_name ? `Hello, ${profile.full_name.split(' ')[0]}` : 'Investor'} back={false} onRefresh={load}>
      {err ? <Body muted>{err}</Body> : !v ? <Loading /> : <InvestorDashboard v={v} />}
      <Body muted>Your capital funds Pesara stock orders under a Mudaraba agreement. Profit is shared only from what Pesara actually earns; it is not guaranteed, and write-offs come off capital in the same share.</Body>
      <Button label="Sign out" variant="ghost" icon="log-out-outline" onPress={signOut} />
    </ScrollScreen>
  );
}
