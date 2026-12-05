import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { colors, fonts } from '@/theme';
import { Shortcut } from '@/components/fx';
import { H } from '@/components/premium';

import { KycGaps } from '@/components/kyc-gaps';
import { NewClients } from '@/components/new-clients';
import { Leaderboard } from '@/components/leaderboard';
import { ToolGroup } from '@/components/tool-grid';
import { OutboxBanner } from '@/components/outbox-banner';
import { Card, Empty, Heading, Loading, Pill, ScrollScreen } from '@/components/ui';
import { formatDate, formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { useT } from '@/lib/i18n';

type Registration = {
  member_id: string | null; full_name: string | null; phone: string; status: string; member_type: string | null; starter_pack: string;
  has_passbook: boolean; savings_minor: number; registered_at: string; maintenance_due_months: number;
};

const STATUS: Record<string, { label: string; tone: 'good' | 'warn' | 'bad' }> = {
  not_signed_up: { label: 'Not on the app yet', tone: 'warn' },
  pending_kyc: { label: 'Details not finished', tone: 'warn' },
  under_review: { label: 'Waiting for approval', tone: 'warn' },
  active: { label: 'Approved', tone: 'good' },
  rejected: { label: 'Not approved', tone: 'bad' },
  suspended: { label: 'On hold', tone: 'bad' },
};

export default function OfficerHome({ inTab = false }: { inTab?: boolean }) {
  const t = useT();
  const [rows, setRows] = useState<Registration[] | null>(null);
  const [more, setMore] = useState(false);
  const [f, setF] = useState<'all' | 'approved' | 'waiting' | 'unpaid'>('all');

  const load = useCallback(() => supabase.rpc('my_registrations').then(({ data }) => setRows((data as Registration[]) ?? [])), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const approved = rows?.filter((r) => r.status === 'active').length ?? 0;
  const isUnpaid = (r: Registration) => !['paid', 'waived', 'checking'].includes(r.starter_pack);
  const unpaid = rows?.filter(isUnpaid).length ?? 0;
  const waiting = rows?.filter((r) => ['not_signed_up', 'pending_kyc', 'under_review'].includes(r.status)).length ?? 0;
  const shown = (rows ?? []).filter((r) => f === 'all' || (f === 'approved' ? r.status === 'active' : f === 'waiting' ? ['not_signed_up', 'pending_kyc', 'under_review'].includes(r.status) : isUnpaid(r)));
  const tile = (n: number, label: string, key: typeof f, lime: boolean) => (
    <Pressable accessibilityRole="button" onPress={() => setF(f === key ? 'all' : key)}
      style={({ pressed }) => ({ flex: 1, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12, gap: 2, backgroundColor: lime || f === key ? H.gold : 'rgba(0,0,0,0.18)', opacity: pressed ? 0.9 : 1 })}>
      <Text style={{ fontFamily: fonts.figure, fontSize: 22, color: lime || f === key ? H.bg : H.cream }}>{String(n)}</Text>
      <Text style={{ fontSize: 12, color: lime || f === key ? H.bg : H.soft }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );

  return (
    <ScrollScreen title={inTab ? t('Clients') : t('Field work')} back={!inTab} onRefresh={load}
      top={
        <View style={{ gap: 14 }}>
          <View style={{ gap: 2 }}>
            <Text style={{ color: H.cream, fontFamily: fonts.figure, fontSize: 52, lineHeight: 56 }}>{rows ? String(rows.length) : '…'}</Text>
            <Text style={{ color: H.soft, fontSize: 15 }}>{t('people you registered')}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {tile(approved, t('Approved'), 'approved', false)}
            {tile(waiting, t('Waiting'), 'waiting', false)}
            {tile(unpaid, t('Fee not paid'), 'unpaid', false)}
          </View>
        </View>
      }>
      <OutboxBanner />
      <View style={{ flexDirection: 'row', paddingHorizontal: 4 }}>
        <Shortcut icon="person-add-outline" label={t('New client')} onPress={() => router.push('/officer/new-client')} primary />
        <Shortcut icon="repeat-outline" label={t('Repeat order')} onPress={() => router.push('/officer/express')} />
        <Shortcut icon="alarm-outline" label={t('Due & late')} onPress={() => router.push('/officer/repayments')} />
        <Shortcut icon="cash-outline" label={t('Collections')} onPress={() => router.push('/officer/collect')} />
      </View>
      <View style={{ flexDirection: 'row', paddingHorizontal: 4 }}>
        <Shortcut icon="create-outline" label={t('To sign')} onPress={() => router.push('/officer/paperwork')} />
        <Shortcut icon="globe-outline" label={t('Leads')} onPress={() => router.push('/officer/leads')} />
        <Shortcut icon="calculator-outline" label={t('Calculator')} onPress={() => router.push('/calculator')} />
        <Shortcut icon={more ? 'chevron-up' : 'grid-outline'} label={t('More')} onPress={() => setMore(!more)} />
      </View>
      {more && (
        <ToolGroup title={t('More tools')} tools={[
          { label: t('Asset, boda or school fees'), icon: 'bicycle-outline', onPress: () => router.push('/officer/product-request') },
          { label: t('Register a member only'), icon: 'person-outline', onPress: () => router.push('/officer/quick') },
          { label: t('Register a whole group'), icon: 'people-circle-outline', onPress: () => router.push('/officer/batch') },
          { label: t('Groups and chamas'), icon: 'people-outline', onPress: () => router.push('/officer/groups') },
          { label: t('Wholesalers and prices'), icon: 'storefront-outline', onPress: () => router.push('/officer/market') },
          { label: t('Fee guide'), icon: 'book-outline', onPress: () => router.push('/officer/fees') },
          { label: t('Check a member record'), icon: 'checkmark-circle-outline', onPress: () => router.push('/officer/check-record') },
          { label: t('Log a complaint'), icon: 'chatbubble-ellipses-outline', onPress: () => router.push('/officer/complaints') },
        ]} />
      )}
      <Leaderboard />
      <NewClients finance={false} />
      <KycGaps />
      <Heading>{f === 'all' ? t('People you registered') : f === 'approved' ? t('Approved') : f === 'waiting' ? t('Waiting') : t('Fee not paid')}</Heading>
      {!rows ? <Loading /> : shown.length === 0 ? (
        <Empty icon="people-outline" title={t('No one yet')} body={t('Members you register appear here with their status.')} />
      ) : (
        <Card>
          {shown.map((r, i) => {
            const s = STATUS[r.status] ?? { label: r.status, tone: 'warn' as const };
            const name = r.full_name ?? formatKenyanPhone(r.phone);
            const initials = (r.full_name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
            const extra = [
              r.starter_pack === 'paid' || r.starter_pack === 'waived' ? null : r.starter_pack === 'checking' ? t('registration being checked') : t('registration not paid'),
              r.savings_minor > 0 ? t('saved {amount}', { amount: formatKsh(r.savings_minor) }) : null,
              r.maintenance_due_months > 0 ? t('maintenance {n} month(s) due', { n: r.maintenance_due_months }) : null,
            ].filter(Boolean).join(' · ');
            return (
              <View key={r.member_id ?? r.phone} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }, i > 0 && { borderTopWidth: 1, borderTopColor: colors.line }]}>
                <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.greenSoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: fonts.display, color: colors.green, fontSize: 15 }}>{initials}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={{ fontWeight: '700', color: colors.ink, fontSize: 15 }} numberOfLines={1}>{name}</Text>
                  <Text style={{ color: colors.muted, fontSize: 13 }} numberOfLines={2}>{[formatDate(r.registered_at), extra].filter(Boolean).join(' · ')}</Text>
                </View>
                <Pill label={t(s.label)} tone={s.tone} />
              </View>
            );
          })}
        </Card>
      )}
    </ScrollScreen>
  );
}
