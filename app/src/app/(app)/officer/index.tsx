import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { fonts } from '@/theme';

import { KycGaps } from '@/components/kyc-gaps';
import { NewClients } from '@/components/new-clients';
import { Leaderboard } from '@/components/leaderboard';
import { ToolGroup } from '@/components/tool-grid';
import { OutboxBanner } from '@/components/outbox-banner';
import { Body, Button, Card, Empty, Heading, ListItem, Loading, ScrollScreen } from '@/components/ui';
import { formatDate, formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { useT } from '@/lib/i18n';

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

export default function OfficerHome({ inTab = false }: { inTab?: boolean }) {
  const t = useT();
  const [rows, setRows] = useState<Registration[] | null>(null);
  const [more, setMore] = useState(false);

  const load = useCallback(() => supabase.rpc('my_registrations').then(({ data }) => setRows((data as Registration[]) ?? [])), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const approved = rows?.filter((r) => r.status === 'active').length ?? 0;
  const unpaid = rows?.filter((r) => !['paid', 'waived', 'checking'].includes(r.starter_pack)).length ?? 0;

  return (
    <ScrollScreen title={inTab ? t('Clients') : t('Field work')} back={!inTab} onRefresh={load}
      top={<View style={{ gap: 2 }}><Text style={{ color: '#F8F6EF', fontFamily: fonts.figure, fontSize: 56, lineHeight: 60 }}>{rows ? String(rows.length) : '…'}</Text><Text style={{ color: '#9FC4B9', fontSize: 15 }}>{t('{n} approved · {u} registration unpaid', { n: approved, u: unpaid })}</Text></View>}>
      <OutboxBanner />
      <Leaderboard />
      <Button label={t('New client')} variant="accent" icon="person-add-outline" onPress={() => router.push('/officer/new-client')} />
      <ToolGroup title={t('Every day')} tools={[
        { label: t('Repeat order'), icon: 'repeat-outline', onPress: () => router.push('/officer/express') },
        { label: t('Due & late'), icon: 'calendar-outline', onPress: () => router.push('/officer/repayments') },
        { label: t('To sign and receipts'), icon: 'create-outline', onPress: () => router.push('/officer/paperwork') },
        { label: t('Website leads'), icon: 'globe-outline', onPress: () => router.push('/officer/leads') },
        { label: t('Send collections to Pesara'), icon: 'cash-outline', onPress: () => router.push('/officer/collect') },
      ]} />
      {!more ? <Button label={t('More tools')} variant="ghost" icon="chevron-down" onPress={() => setMore(true)} /> : (
        <ToolGroup title={t('More tools')} tools={[
          { label: t('Asset, boda or school fees'), icon: 'bicycle-outline', onPress: () => router.push('/officer/product-request') },
          { label: t('Register a member only'), icon: 'person-outline', onPress: () => router.push('/officer/quick') },
          { label: t('Register a whole group'), icon: 'people-circle-outline', onPress: () => router.push('/officer/batch') },
          { label: t('Price calculator'), icon: 'calculator-outline', onPress: () => router.push('/calculator') },
          { label: t('Groups and chamas'), icon: 'people-outline', onPress: () => router.push('/officer/groups') },
          { label: t('Wholesalers and prices'), icon: 'storefront-outline', onPress: () => router.push('/officer/market') },
          { label: t('Fee guide'), icon: 'book-outline', onPress: () => router.push('/officer/fees') },
          { label: t('Check a member record'), icon: 'checkmark-circle-outline', onPress: () => router.push('/officer/check-record') },
          { label: t('Log a complaint'), icon: 'chatbubble-ellipses-outline', onPress: () => router.push('/officer/complaints') },
        ]} />
      )}
      <NewClients finance={false} />
      <KycGaps />
      {rows && rows.length > 0 && (
        <Card>
          <Body>{`${t('{n} registered · {a} approved', { n: rows.length, a: approved })}${unpaid ? ` · ${t('{n} registration not paid', { n: unpaid })}` : ''}`}</Body>
        </Card>
      )}
      <Heading>{t('People you registered')}</Heading>
      {!rows ? <Loading /> : rows.length === 0 ? (
        <Empty icon="people-outline" title={t('No one yet')} body={t('Members you register appear here with their status.')} />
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
                subtitle={`${t(s.label)}${r.starter_pack === 'paid' || r.starter_pack === 'waived' ? '' : r.starter_pack === 'checking' ? ` · ${t('registration being checked')}` : ` · ${t('registration not paid')}`}${r.savings_minor > 0 ? ` · ${t('saved {amount}', { amount: formatKsh(r.savings_minor) })}` : ''}${r.maintenance_due_months > 0 ? ` · ${t('maintenance {n} month(s) due', { n: r.maintenance_due_months })}` : ''}`}
                right={formatDate(r.registered_at)}
              />
            );
          })}
        </Card>
      )}
    </ScrollScreen>
  );
}
