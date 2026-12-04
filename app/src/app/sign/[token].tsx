import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { TopTitle } from '@/components/top';
import { SUPPORT_PHONE_LABEL, supportTel, supportWhatsApp } from '@/lib/support';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ContractGuide, ContractPaper, ContractSummary, ContractSign, type Contract } from '@/components/contract-view';
import { Body, Button, Card, Loading, Mark, TOP_GRADIENT, TOP_GREEN } from '@/components/ui';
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
        <View style={[{ backgroundColor: TOP_GREEN, borderRadius: 28, padding: 20, gap: 16 }, TOP_GRADIENT]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Mark size={44} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.display, fontSize: 22, color: '#fff' }}>Pesara</Text>
              <Text style={{ color: '#C9D6D2' }}>{c?.kind === 'guarantee' ? t('Guarantee to sign') : t('Agreement')}</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {(['en', 'sw'] as Lang[]).map((l) => (
                <Pressable key={l} onPress={() => setLang(l)} accessibilityRole="button" accessibilityState={{ selected: lang === l }}
                  style={{ backgroundColor: lang === l ? '#C8F169' : 'rgba(255,255,255,0.12)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Text style={{ color: lang === l ? '#0A322E' : '#fff', fontWeight: '800' }}>{l.toUpperCase()}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          {c && <TopTitle icon={c.status === 'signed' ? 'checkmark-circle-outline' : 'create-outline'} title={c.name ?? ''}
            sub={c.status === 'signed' ? t('Signed') : t('Read it, then sign with the code we SMS you.')} />}
        </View>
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
