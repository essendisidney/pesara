import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { SUPPORT_PHONE_LABEL, supportTel, supportWhatsApp } from '@/lib/support';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ContractGuide, ContractPaper, ContractSummary, ContractSign, type Contract } from '@/components/contract-view';
import { Body, Button, Card, Loading, Mark, Segmented } from '@/components/ui';
import { useLang, type Lang } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';

// Guarantors open this from the SMS link. No account needed: the link is the key and the SMS code proves the phone.
export default function SignByLink() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { lang, setLang, t } = useLang();
  const [c, setC] = useState<Contract | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('contract_by_token', { p_token: token });
    if (e || !data) return setError(t('This link is not valid. Ask Pesara or your field officer for a new one.'));
    setC(data as Contract);
  }, [token, t]);
  useEffect(() => { load(); }, [load]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 60, maxWidth: 720, width: '100%', alignSelf: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Mark size={44} />
          <View>
            <Text style={{ fontFamily: fonts.display, fontSize: 22, color: colors.ink }}>Pesara</Text>
            <Text style={{ color: colors.muted }}>{c?.kind === 'guarantee' ? t('Guarantee to sign') : t('Agreement')}</Text>
          </View>
        </View>
        <Segmented<Lang> label="" value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'sw', label: 'Kiswahili' }]} />
        {error && (
          <Card>
            <Body>{error}</Body>
            <Button label={`${t('Call Pesara')} · ${SUPPORT_PHONE_LABEL}`} icon="call-outline" onPress={() => Linking.openURL(supportTel)} />
            <Button label={t('WhatsApp Pesara')} variant="ghost" icon="logo-whatsapp" onPress={() => Linking.openURL(supportWhatsApp)} />
          </Card>
        )}
        {!c && !error && <Loading />}
        {c && <ContractSummary body={c.body} />}
        {c && <ContractGuide kind={c.kind} />}
        {c && <ContractPaper body={c.body} collapsible />}
        {c && (
          <ContractSign contract={c}
            send={async () => (await supabase.rpc('send_code_by_token', { p_token: token }))}
            sign={async (name, code) => (await supabase.rpc('sign_by_token', { p_token: token, p_name: name, p_code: code }))}
            onSigned={load} />
        )}
        {c?.kind === 'murabaha' && c.status === 'signed' && (
          <Card style={{ backgroundColor: colors.yellowSoft }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: colors.ink }}>{t('One more step: finish your details')}</Text>
            <Body>{t('Sign in to the Pesara app with this phone number. It will ask for your ID number, date of birth, ID photos and a selfie, if we do not have them yet.')}</Body>
            <Button label={t('Sign in to Pesara')} onPress={() => router.replace('/sign-in')} icon="arrow-forward" />
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
