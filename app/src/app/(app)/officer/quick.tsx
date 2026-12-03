import { router } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';

import { Body, Button, Card, ErrorText, Field, ScrollScreen, Segmented } from '@/components/ui';
import type { Lang } from '@/lib/lang-state';
import { friendlyError } from '@/lib/errors';
import { formatKenyanPhone, normalizeKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { useT } from '@/lib/i18n';

type MemberType = 'duka' | 'rider' | 'trader' | 'chama';
const TYPES: { value: MemberType; label: string }[] = [
  { value: 'duka', label: 'Duka owner' },
  { value: 'rider', label: 'Rider' },
  { value: 'trader', label: 'Trader' },
  { value: 'chama', label: 'Chama member' },
];

// One-minute registration: the officer records who the person is. The member adds their ID and
// photos themselves the first time they open the app with this number.
export default function QuickRegister() {
  const t = useT();
  const [smsLang, setSmsLang] = useState<Lang>('sw');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [type, setType] = useState<MemberType | null>(null);
  const [town, setTown] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ name: string; phone: string }[]>([]);
  const [busy, setBusy] = useState(false);

  async function save() {
    setError(null);
    const p = normalizeKenyanPhone(phone);
    if (name.trim().length < 2) return setError(t('Enter the member’s name.'));
    if (!p) return setError(t('Enter the member’s Kenyan mobile number, e.g. 0712 345 678.'));
    if (!type) return setError(t('Choose what the member does.'));
    setBusy(true);
    const { error: e } = await supabase.rpc('quick_register', { p_phone: p, p_name: name, p_type: type, p_town: town });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    await supabase.rpc('set_phone_language', { p_phone: p, p_language: smsLang });
    setSaved((s) => [{ name: name.trim(), phone: p }, ...s]);
    setName(''); setPhone(''); setTown('');
  }

  return (
    <ScrollScreen title={t('Register a member')}>
      <Body muted>{t('Takes a minute. The member adds their ID and photos later, when they open app.pesara.ke and sign in with this number.')}</Body>
      <Card>
        <Field label={t('Full name')} value={name} onChangeText={setName} autoCapitalize="words" placeholder={t('e.g. Fatima Wanyama')} />
        <Field label={t('Phone number')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0712 345 678" />
        <Segmented label={t('What do they do?')} options={TYPES.map((x) => ({ value: x.value, label: t(x.label) }))} value={type} onChange={setType} />
        <Field label={t('Town or market (optional)')} value={town} onChangeText={setTown} placeholder={t('e.g. Kongowea')} />
        <Segmented<Lang> label={t('SMS language')} value={smsLang} onChange={setSmsLang} options={[{ value: 'sw', label: 'Kiswahili' }, { value: 'en', label: 'English' }]} />
        {error && <ErrorText>{error}</ErrorText>}
        <Button label={t('Save member')} variant="accent" icon="person-add-outline" onPress={save} loading={busy} />
      </Card>
      {saved.length > 0 && (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.good }}>{t('Saved {n} just now', { n: saved.length })}</Text>
          {saved.map((s) => <Body key={s.phone}>{`${s.name} · ${formatKenyanPhone(s.phone)}`}</Body>)}
          <Body muted>{t('Tell each one: open app.pesara.ke, sign in with this number, and finish your details.')}</Body>
          <Button label={t('Record what they paid')} onPress={() => router.push('/officer/collect')} />
        </Card>
      )}
      <Button label={t('Register a whole group from a list')} variant="ghost" icon="people-outline" onPress={() => router.push('/officer/batch')} />
      <Button label={t('Full registration with ID photos')} variant="ghost" onPress={() => router.push('/officer/register')} />
    </ScrollScreen>
  );
}
