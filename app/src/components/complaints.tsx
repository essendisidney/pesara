// Complaints: anyone can log one (members for themselves, staff for a member); admin and operations close them.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Pill, Segmented } from '@/components/ui';
import { formatDate } from '@/lib/money';
import { formatKenyanPhone, normalizeKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { useT } from '@/lib/i18n';

type Category = 'payment' | 'officer' | 'order' | 'fees' | 'sms' | 'app' | 'other';
type Complaint = {
  id: string; phone: string | null; full_name: string | null; category: Category; details: string; status: 'open' | 'resolved';
  resolution: string | null; created_at: string; resolved_at: string | null;
};

export const CATEGORY_LABEL: Record<Category, string> = {
  payment: 'A payment', officer: 'A field officer', order: 'Stock order', fees: 'Fees', sms: 'SMS messages', app: 'The app', other: 'Something else',
};

const CATEGORY_ICON: Record<Category, React.ComponentProps<typeof Ionicons>['name']> = {
  payment: 'card-outline', officer: 'person-outline', order: 'cube-outline', fees: 'receipt-outline', sms: 'chatbubble-outline', app: 'phone-portrait-outline', other: 'ellipsis-horizontal',
};

/** mode: 'member' logs for yourself; 'staff' logs for a member by phone; resolve lets admin/operations close complaints. */
export function ComplaintsPanel({ mode, resolve = false }: { mode: 'member' | 'staff'; resolve?: boolean }) {
  const t = useT();
  const [list, setList] = useState<Complaint[]>([]);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<Category | null>(null);
  const [details, setDetails] = useState('');
  const [answer, setAnswer] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const load = useCallback(() => {
    supabase.from('complaints').select('*').order('status').order('created_at', { ascending: false }).limit(100)
      .then(({ data }) => setList((data as Complaint[]) ?? []));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function log() {
    setError(null); setSaved(null);
    const p = mode === 'staff' ? normalizeKenyanPhone(phone) : null;
    if (mode === 'staff' && !p) return setError(t('Enter the member’s Kenyan mobile number.'));
    if (!category) return setError(t('Choose what the complaint is about.'));
    if (details.trim().length < 5) return setError(t('Describe what happened.'));
    setBusy('log');
    const { error: e } = await supabase.rpc('log_complaint', { p_phone: p, p_name: name.trim() || null, p_category: category, p_details: details.trim() });
    setBusy(null);
    if (e) return setError(e.message);
    setPhone(''); setName(''); setCategory(null); setDetails('');
    setSaved(mode === 'member' ? t('Sent. Pesara will call you back.') : t('Complaint logged.'));
    load();
  }

  async function close(c: Complaint) {
    setError(null);
    setBusy(c.id);
    const { error: e } = await supabase.rpc('resolve_complaint', { p_id: c.id, p_resolution: (answer[c.id] ?? '').trim() });
    setBusy(null);
    if (e) return setError(e.message);
    load();
  }

  const open = list.filter((c) => c.status === 'open');
  const done = list.filter((c) => c.status === 'resolved');

  return (
    <>
      <Heading>{mode === 'member' ? t('Report a problem') : t('Log a complaint')}</Heading>
      <Card>
        {mode === 'staff' && <Field label={t('Member’s phone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0712 345 678" />}
        {mode === 'staff' && <Field label={t('Name (if not on the app)')} value={name} onChangeText={setName} />}
        {mode === 'member' ? (
          // Members pick with picture tiles: bigger to tap, quicker to read.
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.muted }}>{t('What is it about?')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(Object.keys(CATEGORY_LABEL) as Category[]).map((k) => {
                const on = category === k;
                return (
                  <Pressable key={k} onPress={() => setCategory(k)} accessibilityRole="radio" accessibilityState={{ selected: on }}
                    style={{ width: '31%', flexGrow: 1, borderRadius: 18, padding: 12, gap: 8, backgroundColor: on ? colors.yellowSoft : colors.fill, borderWidth: 2, borderColor: on ? colors.green : 'transparent' }}>
                    <View style={{ width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.yellow : colors.card }}>
                      <Ionicons name={CATEGORY_ICON[k]} size={18} color={colors.green} />
                    </View>
                    <Text style={{ fontWeight: '700', color: colors.ink, fontSize: 13.5 }}>{t(CATEGORY_LABEL[k])}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : (
          <Segmented label={t('What is it about?')} value={category} onChange={setCategory}
            options={(Object.keys(CATEGORY_LABEL) as Category[]).map((k) => ({ value: k, label: t(CATEGORY_LABEL[k]) }))} />
        )}
        <Field label={t('What happened?')} value={details} onChangeText={setDetails} multiline numberOfLines={3} />
        {error && <ErrorText>{error}</ErrorText>}
        {saved && <Body>{saved}</Body>}
        <Button label={mode === 'member' ? t('Send to Pesara') : t('Log complaint')} onPress={log} loading={busy === 'log'} />
      </Card>

      {open.length > 0 && <Heading>{t('Open ({n})', { n: open.length })}</Heading>}
      {open.map((c) => (
        <Card key={c.id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ fontWeight: '800', color: colors.ink, flex: 1 }}>{c.full_name ?? (c.phone ? formatKenyanPhone(c.phone) : t('Member'))}</Text>
            <Pill label={t(CATEGORY_LABEL[c.category])} tone="warn" />
          </View>
          <Body>{c.details}</Body>
          <Body muted>{`${c.phone ? formatKenyanPhone(c.phone) + ' · ' : ''}${t('logged {date}', { date: formatDate(c.created_at) })}`}</Body>
          {resolve && (
            <>
              <Field label={t('How it was resolved')} value={answer[c.id] ?? ''} onChangeText={(v) => setAnswer((a) => ({ ...a, [c.id]: v }))} />
              <Button label={t('Mark resolved')} variant="ghost" icon="checkmark-circle-outline" onPress={() => close(c)} loading={busy === c.id} />
            </>
          )}
        </Card>
      ))}
      {done.length > 0 && <Heading>{t('Resolved')}</Heading>}
      {done.slice(0, 20).map((c) => (
        <Card key={c.id}>
          <Text style={{ fontWeight: '700', color: colors.ink }}>{`${c.full_name ?? (c.phone ? formatKenyanPhone(c.phone) : t('Member'))} · ${t(CATEGORY_LABEL[c.category])}`}</Text>
          <Body muted>{c.details}</Body>
          <Body>{t('Resolved {date}: {text}', { date: formatDate(c.resolved_at), text: c.resolution ?? '' })}</Body>
        </Card>
      ))}
    </>
  );
}
