import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, ScrollScreen, Segmented } from '@/components/ui';
import { readMemberList } from '@/lib/batch';
import { friendlyError } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import type { Lang } from '@/lib/lang-state';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { TopStats, TopTitle } from '@/components/top';

type MemberType = 'duka' | 'rider' | 'trader' | 'chama';
const TYPES: { value: MemberType; label: string }[] = [
  { value: 'chama', label: 'Chama member' },
  { value: 'duka', label: 'Duka owner' },
  { value: 'trader', label: 'Trader' },
  { value: 'rider', label: 'Rider' },
];
type Group = { id: string; name: string };
type Result = { name: string; phone: string; ok: boolean; note: string };

// Register a whole chama or market group from one pasted list: a WhatsApp message, Excel rows or
// typed lines. Each person goes through the same one-minute registration as Register a member.
export default function BatchRegister() {
  const t = useT();
  const [text, setText] = useState('');
  const [type, setType] = useState<MemberType>('chama');
  const [town, setTown] = useState('');
  const [smsLang, setSmsLang] = useState<Lang>('sw');
  const [groups, setGroups] = useState<Group[]>([]);
  const [group, setGroup] = useState<string>('none');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [results, setResults] = useState<Result[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    supabase.from('member_groups').select('id, name').order('name').then(({ data }) => setGroups((data as Group[]) ?? []));
  }, []));

  const rows = useMemo(() => readMemberList(text), [text]);
  const good = rows.filter((r) => !r.problem && r.phone);
  const bad = rows.filter((r) => r.problem);

  async function registerAll() {
    setError(null);
    if (good.length === 0) return setError(t('Paste at least one line with a name and a phone number.'));
    setBusy(true); setDone(0);
    const out: Result[] = [];
    for (const r of good) {
      const phone = r.phone!;
      const { data, error: e } = await supabase.rpc('quick_register', { p_phone: phone, p_name: r.name, p_type: type, p_town: town });
      if (e) {
        out.push({ name: r.name, phone, ok: false, note: friendlyError(e) ?? t('Could not register') });
      } else {
        await supabase.rpc('set_phone_language', { p_phone: phone, p_language: smsLang });
        let note = data === 'existing' ? t('Already on Pesara, now listed under you') : t('Registered');
        if (group !== 'none') {
          const { error: g } = await supabase.rpc('add_group_member', { p_group: group, p_name: r.name, p_phone: phone, p_role: 'member' });
          if (g) note += ` · ${t('not added to the group')}: ${friendlyError(g)}`;
        }
        out.push({ name: r.name, phone, ok: true, note });
      }
      setDone(out.length);
    }
    setBusy(false);
    setResults(out);
    if (out.every((x) => x.ok)) setText('');
  }

  if (results) {
    const okN = results.filter((r) => r.ok).length;
    return (
      <ScrollScreen title={t('Register a group')} top={<View style={{ gap: 14 }}>
        <TopTitle icon="people-outline" title={t('{n} of {m} registered', { n: okN, m: results.length })} sub={t('Tell them: open app.pesara.ke and finish their details.')} />
      </View>}>
        <Card>
          {results.map((r) => (
            <View key={r.phone} style={{ flexDirection: 'row', gap: 10, paddingVertical: 6, alignItems: 'flex-start' }}>
              <Ionicons name={r.ok ? 'checkmark-circle' : 'alert-circle'} size={20} color={r.ok ? colors.good : colors.danger} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '600', color: colors.ink }}>{`${r.name} · ${formatKenyanPhone(r.phone)}`}</Text>
                <Text style={{ color: r.ok ? colors.muted : colors.danger, fontSize: 13 }}>{r.note}</Text>
              </View>
            </View>
          ))}
        </Card>
        <Button label={t('Record what they paid')} variant="accent" icon="cash-outline" onPress={() => router.push('/officer/collect')} />
        <Button label={t('Register another group')} variant="ghost" onPress={() => setResults(null)} />
      </ScrollScreen>
    );
  }

  return (
    <ScrollScreen title={t('Register a group')} top={<View style={{ gap: 14 }}>
      <TopTitle icon="people-outline" title={t('A whole chama at once')} sub={t('Paste a list: one name and phone per line.')} />
      {rows.length > 0 && <TopStats items={[{ label: t('Ready'), value: String(good.length), lime: true }, { label: t('Skipped'), value: String(bad.length) }]} />}
    </View>}>
      <Card>
        <Field label={t('The list')} value={text} onChangeText={setText} multiline numberOfLines={8}
          placeholder={'1. Amina Juma 0722 111 222\n2. Peter Otieno 0733 222 333'} />
        <Segmented label={t('What do they do?')} options={TYPES.map((x) => ({ value: x.value, label: t(x.label) }))} value={type} onChange={setType} />
        <Field label={t('Town or market (optional)')} value={town} onChangeText={setTown} placeholder={t('e.g. Kongowea')} />
        {groups.length > 0 && (
          <Segmented label={t('Add them to a group (optional)')} value={group} onChange={setGroup}
            options={[{ value: 'none', label: t('No group') }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} />
        )}
        <Segmented<Lang> label={t('SMS language')} value={smsLang} onChange={setSmsLang} options={[{ value: 'sw', label: 'Kiswahili' }, { value: 'en', label: 'English' }]} />
      </Card>

      {rows.length > 0 && (
        <Card>
          <Heading>{t('{n} ready to register', { n: good.length })}</Heading>
          {rows.map((r) => (
            <View key={r.line} style={{ flexDirection: 'row', gap: 10, paddingVertical: 5, alignItems: 'flex-start' }}>
              <Ionicons name={r.problem ? 'alert-circle-outline' : 'checkmark-circle-outline'} size={20} color={r.problem ? colors.danger : colors.good} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.ink, fontWeight: '600' }}>{r.name || t('(no name)')}{r.phone ? ` · ${formatKenyanPhone(r.phone)}` : ''}</Text>
                {r.problem && <Text style={{ color: colors.danger, fontSize: 13 }}>{`${t('Line {n}', { n: r.line })}: ${t(r.problem)}`}</Text>}
              </View>
            </View>
          ))}
          {bad.length > 0 && <Body muted>{t('Red lines are skipped.')}</Body>}
        </Card>
      )}
      {error && <ErrorText>{error}</ErrorText>}
      <Button label={busy ? t('Registering {n} of {m}…', { n: done, m: good.length }) : t('Register {n} members', { n: good.length })}
        variant="accent" icon="people-outline" onPress={registerAll} loading={busy} disabled={good.length === 0} />
    </ScrollScreen>
  );
}
