import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';

import { Body, Button, Card, Pill } from '@/components/ui';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { useT } from '@/lib/i18n';

type Gap = { name: string | null; phone: string; member_no: string | null; missing: string[];
  open_order: string | null; officer: string | null; signed_in: boolean };

// Approved clients missing ID details. Officers see their own; finance sees everyone.
export function KycGaps({ showOfficer = false }: { showOfficer?: boolean }) {
  const t = useT();
  const [rows, setRows] = useState<Gap[] | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.rpc('kyc_gaps');
    setRows((data as Gap[]) ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!rows || rows.length === 0) return null;
  return (
    <Card style={{ borderLeftWidth: 3, borderLeftColor: colors.brass }}>
      <Text style={{ fontSize: 17, fontWeight: '800', color: colors.ink }}>{t('Clients missing ID ({n})', { n: rows.length })}</Text>
      <Body muted>{t('These clients are approved but we have no ID number, photos or consent on file. Finish them with the client present, or ask them to open the app.')}</Body>
      {rows.map((r) => (
        <View key={r.phone} style={{ borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10, gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontWeight: '700', color: colors.ink, flex: 1 }}>{r.name ?? formatKenyanPhone(r.phone)}</Text>
            {r.member_no && <Pill label={r.member_no} />}
          </View>
          <Body muted>{formatKenyanPhone(r.phone)}{r.open_order ? ` · ${r.open_order}` : ''}{showOfficer && r.officer ? ` · ${r.officer}` : ''}</Body>
          <Body>{t('Missing: {items}', { items: r.missing.map((m) => t(m)).join(', ') })}</Body>
          {!r.signed_in && <Body muted>{t('Has not signed in to the app yet.')}</Body>}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Button label={t('Finish with client')} onPress={() => router.push({ pathname: '/officer/finish-details', params: { phone: r.phone, name: r.name ?? '' } })} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={t('Call')} variant="ghost" icon="call-outline" onPress={() => Linking.openURL(`tel:+${r.phone}`)} />
            </View>
          </View>
        </View>
      ))}
    </Card>
  );
}
