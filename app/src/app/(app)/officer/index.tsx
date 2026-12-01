import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { Body, Button, Card, Empty, Heading, ListItem, Loading, ScrollScreen } from '@/components/ui';
import { formatDate, formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';

type Registration = {
  member_id: string | null; full_name: string | null; phone: string; status: string; member_type: string | null; starter_pack: string;
  has_passbook: boolean; savings_minor: number; registered_at: string; maintenance_due_months: number;
};

const STATUS: Record<string, { label: string; tone: 'green' | 'yellow' | 'red' }> = {
  not_signed_up: { label: 'Not on the app yet', tone: 'yellow' },
  pending_kyc: { label: 'Details not finished', tone: 'yellow' },
  under_review: { label: 'Waiting for approval', tone: 'yellow' },
  active: { label: 'Approved', tone: 'green' },
  rejected: { label: 'Not approved', tone: 'red' },
  suspended: { label: 'On hold', tone: 'red' },
};

export default function OfficerHome() {
  const [rows, setRows] = useState<Registration[] | null>(null);

  const load = useCallback(() => supabase.rpc('my_registrations').then(({ data }) => setRows((data as Registration[]) ?? [])), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const approved = rows?.filter((r) => r.status === 'active').length ?? 0;
  const unpaid = rows?.filter((r) => !['paid', 'waived', 'checking'].includes(r.starter_pack)).length ?? 0;

  return (
    <ScrollScreen title="Field officer" onRefresh={load}>
      <Button label="Register a member" variant="accent" icon="person-add-outline" onPress={() => router.push('/officer/quick')} />
      <Button label="Duka Stock Express" icon="cart-outline" onPress={() => router.push('/officer/express')} />
      <Button label="Price calculator" icon="calculator-outline" onPress={() => router.push('/calculator')} />
      <Button label="Repayments: due and late" icon="calendar-outline" onPress={() => router.push('/officer/repayments')} />
      <Button label="Send collections to Pesara" icon="cash-outline" onPress={() => router.push('/officer/collect')} />
      <Button label="Groups and chamas" icon="people-outline" onPress={() => router.push('/officer/groups')} />
      <Button label="Log a complaint" variant="ghost" icon="chatbubble-ellipses-outline" onPress={() => router.push('/officer/complaints')} />
      <Button label="Fee guide" variant="ghost" icon="book-outline" onPress={() => router.push('/officer/fees')} />
      {rows && rows.length > 0 && (
        <Card>
          <Body>{`${rows.length} registered · ${approved} approved${unpaid ? ` · ${unpaid} registration not paid` : ''}`}</Body>
        </Card>
      )}
      <Heading>People you registered</Heading>
      {!rows ? <Loading /> : rows.length === 0 ? (
        <Empty icon="people-outline" title="No one yet" body="Members you register appear here with their status." />
      ) : (
        <Card>
          {rows.map((r) => {
            const s = STATUS[r.status] ?? { label: r.status, tone: 'yellow' as const };
            return (
              <ListItem
                key={r.member_id ?? r.phone}
                icon={r.status === 'active' ? 'checkmark-circle' : 'time-outline'}
                tone={s.tone}
                title={r.full_name ?? formatKenyanPhone(r.phone)}
                subtitle={`${s.label}${r.starter_pack === 'paid' || r.starter_pack === 'waived' ? '' : r.starter_pack === 'checking' ? ' · registration being checked' : ' · registration not paid'}${r.savings_minor > 0 ? ` · saved ${formatKsh(r.savings_minor)}` : ''}${r.maintenance_due_months > 0 ? ` · maintenance ${r.maintenance_due_months} month${r.maintenance_due_months > 1 ? 's' : ''} due` : ''}`}
                right={formatDate(r.registered_at)}
              />
            );
          })}
        </Card>
      )}
    </ScrollScreen>
  );
}
