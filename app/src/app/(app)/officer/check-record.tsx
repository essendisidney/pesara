import { useState } from 'react';
import { Text, View } from 'react-native';
import { TopTitle, T } from '@/components/top';
import { Ionicons } from '@expo/vector-icons';

import { Body, Button, Card, ErrorText, Field, ScrollScreen } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

// Someone shows a Pesara record (e.g. a supplier or lender asks): confirm the member number and check code match.
export default function CheckRecord() {
  const t = useT();
  const [no, setNo] = useState('');
  const [code, setCode] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [res, setRes] = useState<{ valid: boolean; name?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function check() {
    setError(null); setRes(null);
    const { data, error: e } = await supabase.rpc('check_member_record', { p_member_no: no, p_code: code, p_date: date });
    if (e) return setError(friendlyError(e));
    setRes(data as { valid: boolean; name?: string });
  }
  return (
    <ScrollScreen title={t('Check a member record')} top={<View style={{ gap: 14 }}>
      <TopTitle icon="shield-checkmark-outline" title={t('Is this record real?')} sub={t('Enter the details printed on the record.')} />
      {res && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: res.valid ? T.lime : '#FFB4AB', borderRadius: 18, padding: 14 }}>
          <Ionicons name={res.valid ? 'checkmark-circle' : 'close-circle'} size={26} color={T.bg} />
          <Text style={{ flex: 1, color: T.bg, fontWeight: '800', fontSize: 15 }}>
            {res.valid ? t('Genuine: this is {name}\'s Pesara record.', { name: res.name ?? '' }) : t('Does not match. Do not rely on this record.')}</Text>
        </View>
      )}
    </View>}>
      <Card>
        <Field label={t('Member number')} value={no} onChangeText={setNo} autoCapitalize="characters" />
        <Field label={t('Check code')} value={code} onChangeText={setCode} autoCapitalize="characters" maxLength={8} />
        <Field label={t('Date on the record (YYYY-MM-DD)')} value={date} onChangeText={setDate} />
        <Button label={t('Check')} variant="accent" onPress={check} />
        {error && <ErrorText>{error}</ErrorText>}
      </Card>
    </ScrollScreen>
  );
}
