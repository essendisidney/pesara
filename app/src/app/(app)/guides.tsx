// Profile → Staff guides: the guides a staff member's role may read, each downloadable as a stamped PDF.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text } from 'react-native';

import { DownloadButton } from '@/components/download-button';
import { Body, Card, Empty, Loading, ScrollScreen } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { formatDate } from '@/lib/money';
import { downloadGuide } from '@/lib/pdf';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

type Guide = { slug: string; title: string; edition: string; updated_at: string };

export default function Guides() {
  const t = useT();
  const [rows, setRows] = useState<Guide[] | null>(null);
  useFocusEffect(useCallback(() => {
    supabase.from('staff_guides').select('slug, title, edition, updated_at').order('title').then(({ data }) => setRows((data as Guide[]) ?? []));
  }, []));
  return (
    <ScrollScreen title={t('Staff guides')}>
      <Body muted>{t('How we work at Pesara. Each copy is made for you and stamped. Keep it to yourself: it is not for members or anyone outside Pesara.')}</Body>
      {!rows ? <Loading /> : rows.length === 0 ? <Empty icon="book-outline" title={t('No guides for you yet')} body={t('Ask the Head of Operations.')} /> : rows.map((g) => (
        <Card key={g.slug}>
          <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 16 }}>{t(g.title)}</Text>
          <Body muted>{`${g.edition} · ${t('updated {date}', { date: formatDate(g.updated_at.slice(0, 10)) })}`}</Body>
          <DownloadButton label={t('Download (PDF)')} run={() => downloadGuide(g.slug)} />
        </Card>
      ))}
    </ScrollScreen>
  );
}
