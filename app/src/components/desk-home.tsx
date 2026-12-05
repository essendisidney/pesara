import { TopSkeleton } from '@/components/top';
// Home for heads of department (CEO, finance, operations, growth): only their jobs for today, each one
// tap away, and the four numbers that matter to them. Everything else stays behind "All tools".
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { H, SoftCard, TaskRow, shillings } from '@/components/premium';
import { Shortcut } from '@/components/fx';
import { ErrorText, Loading } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';

type Job = { key: string; label: string; count: number; amount_minor?: number | null; route: string };
type Num = { label: string; value: number; of?: number; money?: boolean };
type Desk = { desk: 'ceo' | 'finance' | 'operations' | 'growth' | 'owner'; jobs: Job[]; numbers: Num[] };

const ICON: Record<string, React.ComponentProps<typeof Ionicons>['name']> = {
  approve: 'checkmark-done', second: 'shield-checkmark', members: 'person-add', confirm: 'cash', payout: 'storefront',
  sms: 'chatbox-ellipses', staff: 'people', unsigned: 'create', kyc: 'id-card', late: 'alarm', remits: 'wallet',
  complaints: 'chatbubbles', leads: 'globe', statement: 'document-text', nomember: 'help-circle', close: 'lock-closed', signins: 'warning', feedback: 'chatbubble-ellipses',
};
const TITLE: Record<Desk['desk'], string> = {
  ceo: 'CEO', finance: 'Finance', operations: 'Operations', growth: 'Growth', owner: 'Owner',
};

export function DeskHome({ part }: { part?: 'top' | 'rest' } = {}) {
  const t = useT();
  const [d, setD] = useState<Desk | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    supabase.rpc('desk_today').then(({ data, error: e }) => {
      if (e) return setError(friendlyError(e));
      setError(null);
      setD(data as Desk);
    });
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (error) return <ErrorText>{error}</ErrorText>;
  // While loading, the same shapes as the real page, so nothing jumps when the numbers arrive.
  if (!d) return part === 'top' ? <TopSkeleton lines={1} /> : <Loading />;
  // Real jobs first (count > 0), then standing tasks (count -1). Jobs with nothing to do are hidden.
  const due = d.jobs.filter((j) => j.count > 0);
  const standing = d.jobs.filter((j) => j.count < 0);
  const go = (route: string) => router.push(route as Href);

  if (part === 'top') {
    const n = due.reduce((a, j) => a + j.count, 0);
    const job = (k: string) => d.jobs.find((j) => j.key === k);
    const inJob = job('confirm'), outJob = job('payout');
    const tile = (label: string, j: Job | undefined, sub: string, lime: boolean) => (
      <Pressable accessibilityRole="button" onPress={() => j && go(j.route)}
        style={({ pressed }) => ({ flex: 1, borderRadius: 20, padding: 14, gap: 4, backgroundColor: lime ? H.gold : 'rgba(0,0,0,0.18)', opacity: pressed ? 0.9 : 1 })}>
        <Text style={{ fontSize: 14, fontWeight: '700', color: lime ? H.bg : H.cream }}>{label}</Text>
        <Text style={{ fontFamily: fonts.figure, fontSize: 34, lineHeight: 38, color: lime ? H.bg : H.cream }}>{String(Math.max(0, j?.count ?? 0))}</Text>
        <Text style={{ fontSize: 13, color: lime ? H.bg : H.soft }}>{sub}</Text>
      </Pressable>
    );
    return (
      <View style={{ gap: 14 }}>
        <View style={{ gap: 4 }}>
          <Text style={{ color: H.soft, fontSize: 15 }}>{t(TITLE[d.desk])}</Text>
          <Text style={{ color: H.cream, fontFamily: fonts.figure, fontSize: 52, lineHeight: 56 }}>{String(n)}</Text>
          <Text style={{ color: H.soft, fontSize: 15 }}>{n === 0 ? t('All clear. Nothing is waiting for you.') : n === 1 ? t('thing waiting for you today') : t('things waiting for you today')}</Text>
        </View>
        {(inJob || outJob) && (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {inJob && tile(t('Money in'), inJob, t('to confirm'), (inJob.count ?? 0) > 0)}
            {outJob && tile(t('Money out'), outJob, t('to pay'), !((inJob?.count ?? 0) > 0) && (outJob.count ?? 0) > 0)}
          </View>
        )}
      </View>
    );
  }
  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 }}>
        <Shortcut icon="speedometer-outline" label={t('At a glance')} onPress={() => go('/glance')} primary />
        {(d.desk === 'finance' || d.desk === 'ceo' || d.desk === 'owner') && <Shortcut icon="book-outline" label={t('Books')} onPress={() => go('/admin/books')} />}
        {(d.desk === 'operations') && <Shortcut icon="alarm-outline" label={t('Due and late')} onPress={() => go('/officer/repayments')} />}
        {(d.desk === 'growth') && <Shortcut icon="globe-outline" label={t('Leads')} onPress={() => go('/officer/leads')} />}
        <Shortcut icon="people-outline" label={t('Members')} onPress={() => go('/admin?tab=members')} />
        <Shortcut icon="calculator-outline" label={t('Calculator')} onPress={() => go('/calculator')} />
        <Shortcut icon="grid-outline" label={t('All tools')} onPress={() => go('/admin')} />
      </View>

      <SoftCard>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 4 }}>
          <Text style={{ fontFamily: fonts.displayMedium, fontSize: 20, color: colors.ink }}>{t('Your jobs today')}</Text>
        </View>
        {due.length === 0 && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14 }}>
            <Ionicons name="checkmark-circle" size={22} color={colors.green} />
            <Text style={{ color: colors.ink, fontSize: 14.5 }}>{t('All clear. Nothing is waiting for you.')}</Text>
          </View>
        )}
        {[...due, ...standing].map((j, i, all) => (
          <TaskRow key={j.key} icon={ICON[j.key] ?? 'ellipse'} tone={j.count > 0 ? (j.key === 'late' || j.key === 'unsigned' || j.key === 'signins' ? 'red' : 'gold') : 'grey'}
            title={t(j.label)}
            sub={j.amount_minor ? `KSh ${shillings(j.amount_minor)}` : undefined}
            count={j.count > 0 ? j.count : undefined}
            action={t('Open')} onPress={() => go(j.route)} last={i === all.length - 1} />
        ))}
      </SoftCard>

      {d.numbers.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {d.numbers.map((n) => (
            <View key={n.label} style={{ flexGrow: 1, flexBasis: '45%', backgroundColor: colors.card, borderRadius: 16, padding: 14, gap: 4 }}>
              <Text style={{ fontSize: 12.5, color: colors.muted, fontWeight: '600' }}>{t(n.label)}</Text>
              <Text style={{ fontFamily: fonts.figure, fontSize: 24, color: colors.ink, fontVariant: ['tabular-nums'] }}>
                {n.money ? `KSh ${shillings(n.value)}` : n.value.toLocaleString('en-KE')}
                {n.of ? <Text style={{ fontSize: 14, color: colors.muted }}>{` / ${n.of}`}</Text> : null}
              </Text>
              {n.of ? (
                <View style={{ height: 5, borderRadius: 3, backgroundColor: colors.line, overflow: 'hidden', marginTop: 4 }}>
                  <View style={{ width: `${Math.min(100, Math.round((n.value / n.of) * 100))}%`, height: 5, backgroundColor: colors.green }} />
                </View>
              ) : null}
            </View>
          ))}
        </View>
      )}

    </View>
  );
}
