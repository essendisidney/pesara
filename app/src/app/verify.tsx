import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';

import { OtpBoxes } from '@/components/otp-boxes';
import { Body, ErrorText, ScrollScreen, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { setLastPhone } from '@/lib/last-phone';
import { formatKenyanPhone } from '@/lib/phone';
import { useT } from '@/lib/i18n';
import { colors } from '@/theme';

const RESEND_AFTER = 30;

export default function Verify() {
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const { verifyCode, sendCode } = useAuth();
  const t = useT();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [wait, setWait] = useState(RESEND_AFTER);
  const busy = useRef(false);

  // Opened without a number (a refresh, an old link): start again at sign-in.
  useEffect(() => { if (!phone) router.replace('/sign-in'); }, [phone]);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  // Android Chrome reads the code straight from the SMS (the SMS ends with "@app.pesara.ke #123456").
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !('OTPCredential' in window)) return;
    const ac = new AbortController();
    (navigator.credentials.get({ otp: { transport: ['sms'] }, signal: ac.signal } as CredentialRequestOptions) as Promise<{ code?: string } | null>)
      .then((c) => { if (c?.code) setCode(c.code.replace(/\D/g, '').slice(0, 6)); })
      .catch(() => undefined);
    return () => ac.abort();
  }, []);

  useEffect(() => {
    if (code.length !== 6 || busy.current) return;
    busy.current = true;
    setChecking(true);
    setError(null);
    verifyCode(phone, code).then((err) => {
      busy.current = false;
      setChecking(false);
      if (err) { setError(t(err)); setCode(''); }
      else setLastPhone(phone); // the app moves on to choosing a PIN
    });
  }, [code, phone, verifyCode, t]);

  async function resend() {
    setError(null);
    setCode('');
    const err = await sendCode(phone);
    if (err) setError(t(err));
    else setWait(RESEND_AFTER);
  }

  return (
    <ScrollScreen>
      <View style={{ gap: 8, marginBottom: 8 }}>
        <Title>{t('Enter the code')}</Title>
        <Body muted>{t('We sent it to {phone}.', { phone: formatKenyanPhone(phone ?? '') })}</Body>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <Text style={{ color: colors.green, fontWeight: '700' }}>{t('Wrong number? Change it')}</Text>
        </Pressable>
      </View>
      <OtpBoxes value={code} onChange={(v) => { setError(null); setCode(v); }} error={!!error} />
      <View style={{ minHeight: 28, justifyContent: 'center' }}>
        {checking ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ActivityIndicator color={colors.green} />
            <Text style={{ color: colors.muted }}>{t('Checking…')}</Text>
          </View>
        ) : error ? <ErrorText>{error}</ErrorText> : null}
      </View>
      {wait > 0 ? (
        <Text style={{ color: colors.muted, textAlign: 'center' }}>{t('Resend code in {s}s', { s: wait })}</Text>
      ) : (
        <Pressable onPress={resend} hitSlop={8}>
          <Text style={{ color: colors.green, fontWeight: '800', textAlign: 'center' }}>{t('Resend code')}</Text>
        </Pressable>
      )}
    </ScrollScreen>
  );
}
