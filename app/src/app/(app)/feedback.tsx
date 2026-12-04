// Suggest a change (everyone) and, for the owner, CEO and operations/IT, the list of suggestions.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, ScrollScreen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Rating = 'hard' | 'okay' | 'easy';
type Item = { id: string; name: string | null; role: string; rating: Rating | null; body: string; at: string; read: boolean };
const FACES: { key: Rating; face: string; label: string }[] = [
  { key: 'hard', face: '😟', label: 'Hard' }, { key: 'okay', face: '😐', label: 'Okay' }, { key: 'easy', face: '😀', label: 'Easy' },
];

export default function Feedback() {
  const t = useT();
  const { profile } = useAuth();
  const staff = profile?.role === 'admin' || profile?.role === 'operations';
  const [rating, setRating] = useState<Rating | null>(null);
  const [body, setBody] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);

  const load = useCallback(async () => {
    if (!staff) return;
    const { data } = await supabase.rpc('feedback_list');
    setItems((data as Item[]) ?? []);
    supabase.rpc('mark_feedback_read').then(() => undefined, () => undefined);
  }, [staff]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function send() {
    setError(null);
    const { error: e } = await supabase.rpc('send_feedback', { p_rating: rating, p_body: body, p_screen: null });
    if (e) return setError(friendlyError(e));
    setSent(true); setBody(''); setRating(null); load();
  }

  return (
    <ScrollScreen title={t('Suggest a change')} onRefresh={staff ? load : undefined}>
      {sent ? (
        <Card><Body>{t('Thank you. The team reads every suggestion.')}</Body>
          <Button label={t('Send another')} variant="ghost" onPress={() => setSent(false)} /></Card>
      ) : (
        <Card>
          <Body>{t('How easy is the app to use?')}</Body>
          <View style={{ flexDirection: 'row', gap: 8, marginVertical: 8 }}>
            {FACES.map((f) => (
              <Pressable key={f.key} onPress={() => setRating(f.key)} accessibilityRole="button" accessibilityState={{ selected: rating === f.key }}
                style={{ flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 12, borderWidth: 2,
                  borderColor: rating === f.key ? colors.green : colors.line, backgroundColor: colors.card }}>
                <Text style={{ fontSize: 26 }}>{f.face}</Text>
                <Text style={{ color: colors.ink, fontWeight: '600' }}>{t(f.label)}</Text>
              </Pressable>
            ))}
          </View>
          <Field label={t('What should we change or add?')} value={body} onChangeText={setBody} multiline maxLength={1000} />
          {error && <ErrorText>{error}</ErrorText>}
          <Button label={t('Send')} onPress={send} disabled={body.trim().length < 3} />
        </Card>
      )}
      {staff && items && (
        <>
          <Heading>{t('Suggestions')}</Heading>
          {items.length === 0 && <Body muted>{t('None yet.')}</Body>}
          {items.map((i) => (
            <Card key={i.id}>
              <Body muted>{`${i.name ?? '—'} · ${t(i.role)} · ${new Date(i.at).toLocaleString('en-KE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}${i.read ? '' : ` · ${t('new')}`}`}</Body>
              <Body>{`${i.rating ? FACES.find((f) => f.key === i.rating)!.face + ' ' : ''}${i.body}`}</Body>
            </Card>
          ))}
        </>
      )}
    </ScrollScreen>
  );
}
