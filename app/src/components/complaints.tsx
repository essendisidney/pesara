// Complaints: anyone can log one (members for themselves, staff for a member); admin and operations close them.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Pill, Segmented } from '@/components/ui';
import { formatDate } from '@/lib/money';
import { formatKenyanPhone, normalizeKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Category = 'payment' | 'officer' | 'order' | 'fees' | 'sms' | 'app' | 'other';
type Complaint = {
  id: string; phone: string | null; full_name: string | null; category: Category; details: string; status: 'open' | 'resolved';
  resolution: string | null; created_at: string; resolved_at: string | null;
};

export const CATEGORY_LABEL: Record<Category, string> = {
  payment: 'A payment', officer: 'A field officer', order: 'Stock order', fees: 'Fees', sms: 'SMS messages', app: 'The app', other: 'Something else',
};

/** mode: 'member' logs for yourself; 'staff' logs for a member by phone; resolve lets admin/operations close complaints. */
export function ComplaintsPanel({ mode, resolve = false }: { mode: 'member' | 'staff'; resolve?: boolean }) {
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
    if (mode === 'staff' && !p) return setError('Enter the member\'s Kenyan mobile number.');
    if (!category) return setError('Choose what the complaint is about.');
    if (details.trim().length < 5) return setError('Describe what happened.');
    setBusy('log');
    const { error: e } = await supabase.rpc('log_complaint', { p_phone: p, p_name: name.trim() || null, p_category: category, p_details: details.trim() });
    setBusy(null);
    if (e) return setError(e.message);
    setPhone(''); setName(''); setCategory(null); setDetails('');
    setSaved(mode === 'member' ? 'Sent. Pesara will call you back.' : 'Complaint logged.');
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
      <Heading>{mode === 'member' ? 'Report a problem' : 'Log a complaint'}</Heading>
      <Card>
        {mode === 'staff' && <Field label="Member's phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0712 345 678" />}
        {mode === 'staff' && <Field label="Name (if not on the app)" value={name} onChangeText={setName} />}
        <Segmented label="What is it about?" value={category} onChange={setCategory}
          options={(Object.keys(CATEGORY_LABEL) as Category[]).map((k) => ({ value: k, label: CATEGORY_LABEL[k] }))} />
        <Field label="What happened?" value={details} onChangeText={setDetails} multiline numberOfLines={3} />
        {error && <ErrorText>{error}</ErrorText>}
        {saved && <Body>{saved}</Body>}
        <Button label={mode === 'member' ? 'Send to Pesara' : 'Log complaint'} onPress={log} loading={busy === 'log'} />
      </Card>

      {open.length > 0 && <Heading>{`Open (${open.length})`}</Heading>}
      {open.map((c) => (
        <Card key={c.id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ fontWeight: '800', color: colors.ink, flex: 1 }}>{c.full_name ?? (c.phone ? formatKenyanPhone(c.phone) : 'Member')}</Text>
            <Pill label={CATEGORY_LABEL[c.category]} tone="warn" />
          </View>
          <Body>{c.details}</Body>
          <Body muted>{`${c.phone ? formatKenyanPhone(c.phone) + ' · ' : ''}logged ${formatDate(c.created_at)}`}</Body>
          {resolve && (
            <>
              <Field label="How it was resolved" value={answer[c.id] ?? ''} onChangeText={(v) => setAnswer((a) => ({ ...a, [c.id]: v }))} />
              <Button label="Mark resolved" variant="ghost" icon="checkmark-circle-outline" onPress={() => close(c)} loading={busy === c.id} />
            </>
          )}
        </Card>
      ))}
      {done.length > 0 && <Heading>Resolved</Heading>}
      {done.slice(0, 20).map((c) => (
        <Card key={c.id}>
          <Text style={{ fontWeight: '700', color: colors.ink }}>{`${c.full_name ?? (c.phone ? formatKenyanPhone(c.phone) : 'Member')} · ${CATEGORY_LABEL[c.category]}`}</Text>
          <Body muted>{c.details}</Body>
          <Body>{`Resolved ${formatDate(c.resolved_at)}: ${c.resolution ?? ''}`}</Body>
        </Card>
      ))}
    </>
  );
}
