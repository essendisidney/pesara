// Questions and answers on the Help page: search, then tap a question to open its answer.
// Staff also see "For the team". The same list fills the website's FAQ page (see lib/faq.ts).
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { Card } from '@/components/ui';
import { FAQ } from '@/lib/faq';
import { useT } from '@/lib/i18n';
import { getLang } from '@/lib/lang-state';
import { colors, fonts } from '@/theme';

export function FaqList({ staff }: { staff: boolean }) {
  const t = useT();
  const sw = getLang() === 'sw';
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const s = q.trim().toLowerCase();
  const sections = FAQ.filter((sec) => staff || !sec.staff)
    .map((sec) => ({ ...sec, items: sec.items.filter((f) => { const [a, b] = sw ? f.sw : f.en; return !s || `${a} ${b}`.toLowerCase().includes(s); }) }))
    .filter((sec) => sec.items.length > 0);

  return (
    <View style={{ gap: 12 }}>
      <Text style={{ fontFamily: fonts.display, fontSize: 20, color: colors.ink }}>{t('Questions')}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, borderRadius: 999, paddingHorizontal: 16, height: 50, borderWidth: 1, borderColor: colors.line }}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder={t('Search the questions')} placeholderTextColor="#9AA8A2"
          accessibilityLabel={t('Search the questions')} style={{ flex: 1, fontSize: 16, color: colors.ink, height: 48 }} />
        {!!q && <Pressable onPress={() => setQ('')} hitSlop={10} accessibilityLabel={t('Close')}><Ionicons name="close-circle" size={18} color={colors.muted} /></Pressable>}
      </View>
      {sections.length === 0 && <Text style={{ color: colors.muted }}>{t('No question matches. Call or WhatsApp us instead.')}</Text>}
      {sections.map((sec) => (
        <View key={sec.id} style={{ gap: 6 }}>
          <Text style={{ fontFamily: fonts.displayMedium, fontSize: 15, color: colors.muted }}>{sw ? sec.sw : sec.en}</Text>
          <Card style={{ paddingVertical: 4, gap: 0 }}>
            {sec.items.map((f, i) => {
              const key = `${sec.id}.${f.id}`;
              const on = open === key || !!s;
              const [question, answer] = sw ? f.sw : f.en;
              return (
                <View key={key} style={i > 0 ? { borderTopWidth: 1, borderTopColor: colors.line } : undefined}>
                  <Pressable accessibilityRole="button" accessibilityState={{ expanded: on }} onPress={() => setOpen(open === key ? null : key)}
                    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14, opacity: pressed ? 0.7 : 1 })}>
                    <Text style={{ flex: 1, fontWeight: '700', fontSize: 15, color: colors.ink }}>{question}</Text>
                    <Ionicons name={on ? 'remove' : 'add'} size={20} color={colors.green} />
                  </Pressable>
                  {on && <Text style={{ fontSize: 14.5, lineHeight: 21, color: colors.ink, paddingBottom: 14 }}>{answer}</Text>}
                </View>
              );
            })}
          </Card>
        </View>
      ))}
    </View>
  );
}
