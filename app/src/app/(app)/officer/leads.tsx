import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Share, Text, View } from 'react-native';

import { Body, Button, Card, Empty, ErrorText, Loading, Pill, ScrollScreen } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { formatDate, formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { TopButton, TopStats, TopTitle, TopSkeleton } from '@/components/top';

type Lead = {
  id: string; full_name: string; phone: string; area: string; business: string; amount_minor: number | null;
  source: string; status: 'new' | 'called' | 'registered' | 'not_interested'; note: string | null; officer: string | null;
  created_at: string; called_at: string | null;
};

const TONE = { new: 'warn', called: 'neutral', registered: 'good', not_interested: 'neutral' } as const;
const LABEL = { new: 'Call today', called: 'Called', registered: 'Registered', not_interested: 'Not interested' } as const;

// People who asked on pesara.ke for stock. Call them the same day, then register them.
export default function Leads() {
  const t = useT();
  const [rows, setRows] = useState<Lead[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const load = useCallback(() => supabase.rpc('my_leads', { p_days: 60 }).then(({ data }) => setRows((data as Lead[]) ?? [])), []);
  useFocusEffect(useCallback(() => { load(); supabase.rpc('my_link').then(({ data }) => setLink((data as string | null) ?? null)); }, [load]));
  // Every client who asks through this link (or the officer's QR card) comes straight to this officer.
  function shareLink() {
    if (!link) return;
    Share.share({ message: t('Get stock for your duka from Pesara, at a fixed price with no interest. Ask here and I will call you: ') + link });
  }

  async function mark(id: string, status: Lead['status']) {
    setError(null);
    const { error: e } = await supabase.rpc('update_lead', { p_lead: id, p_status: status });
    if (e) setError(friendlyError(e)); else load();
  }
  function call(l: Lead) {
    Linking.openURL(`tel:+${l.phone}`);
    if (l.status === 'new') mark(l.id, 'called');
  }
  function register(l: Lead) {
    router.push({ pathname: '/officer/new-client', params: {
      name: l.full_name, phone: `0${l.phone.slice(3)}`, business: l.business, town: l.area,
      amount: l.amount_minor ? String(l.amount_minor / 100) : '',
    } });
  }

  if (!rows) return <ScrollScreen title={t('Website leads')} top={<TopSkeleton />}><Loading /></ScrollScreen>;
  return (
    <ScrollScreen title={t('Website leads')} onRefresh={load} top={<View style={{ gap: 14 }}>
      <TopTitle icon="globe-outline" title={t('Call them the same day.')} sub={link ? t('Everyone who asks through your link comes to you.') : undefined} />
      <TopStats items={[
        { label: t('Call today'), value: String(rows.filter((l) => l.status === 'new').length), lime: true },
        { label: t('Called'), value: String(rows.filter((l) => l.status === 'called').length) },
        { label: t('Registered'), value: String(rows.filter((l) => l.status === 'registered').length) },
      ]} />
      {link && <TopButton label={t('Share my link')} icon="share-social-outline" onPress={shareLink} />}
    </View>}>
      {error && <ErrorText>{error}</ErrorText>}
      {rows.length === 0 && <Empty icon="globe-outline" title={t('No leads yet')} body={t('New leads in your area show here.')} />}
      {rows.map((l) => (
        <Card key={l.id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ fontWeight: '800', color: colors.ink, flex: 1 }}>{l.full_name}</Text>
            <Pill label={t(LABEL[l.status])} tone={TONE[l.status]} />
          </View>
          <Body>{`${formatKenyanPhone(l.phone)} · ${l.area} · ${l.business}${l.amount_minor ? ` · ${formatKsh(l.amount_minor)}` : ''}`}</Body>
          <Text style={{ color: colors.muted, fontSize: 13 }}>{`${formatDate(l.created_at)} · ${t('from')} ${l.source}${l.officer ? ` · ${l.officer}` : ''}`}</Text>
          {l.status !== 'registered' && l.status !== 'not_interested' && (
            <>
              <Button label={t('Call')} icon="call-outline" variant={l.status === 'new' ? 'accent' : undefined} onPress={() => call(l)} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}><Button label={t('Register')} variant="ghost" icon="person-add-outline" onPress={() => register(l)} /></View>
                <View style={{ flex: 1 }}><Button label={t('Not interested')} variant="ghost" icon="close-outline" onPress={() => mark(l.id, 'not_interested')} /></View>
              </View>
              {l.status === 'called' && <Button label={t('Mark registered')} variant="ghost" icon="checkmark-outline" onPress={() => mark(l.id, 'registered')} />}
            </>
          )}
        </Card>
      ))}
    </ScrollScreen>
  );
}
