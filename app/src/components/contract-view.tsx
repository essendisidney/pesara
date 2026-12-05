// Reading and signing an agreement: the full text on a paper card, then name + SMS code.
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Pill } from '@/components/ui';
import { useLang } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius, shadow } from '@/theme';
import { dateLocale } from '@/lib/lang-state';
import { downloadContract } from '@/lib/pdf';

export type Contract = {
  kind: 'murabaha' | 'guarantee' | 'employment'; status: 'pending' | 'signed' | 'void'; body: string; name: string | null;
  phone_hint: string; signed_at: string | null; signed_name: string | null; body_sha256?: string | null; signature_sha256?: string | null;
};

const flushSms = () => { supabase.functions.invoke('sms-outbox').catch(() => undefined); };

/** Prints just the agreement (browser "Save as PDF"). */
function printContract(c: Contract) {
  if (Platform.OS !== 'web') return;
  const w = window.open('', '_blank');
  if (!w) return;
  const esc = (s: string) => s.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]!));
  const seal = c.status === 'signed'
    ? `<p class="seal">Signed electronically by <b>${esc(c.signed_name ?? '')}</b> on ${esc(new Date(c.signed_at!).toLocaleString('en-KE'))} with a one-time SMS code to ${esc(c.phone_hint)}.<br>Document fingerprint (SHA-256): ${esc(c.body_sha256 ?? '')}<br>Signature fingerprint: ${esc(c.signature_sha256 ?? '')}</p>`
    : '<p class="seal">Not yet signed.</p>';
  w.document.write(`<!doctype html><title>Pesara agreement</title><style>body{font:14px/1.55 Georgia,serif;max-width:720px;margin:32px auto;padding:0 20px;color:#111}
pre{white-space:pre-wrap;font:inherit}.seal{border-top:1px solid #999;margin-top:24px;padding-top:12px;font:12px/1.5 system-ui,sans-serif;color:#333;word-break:break-all}</style>
<pre>${esc(c.body)}</pre>${seal}`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}

const GUIDE_SW: Partial<Record<Contract['kind'], string[]>> = {
  murabaha: [
    'Pesara inanunua bidhaa zilizoorodheshwa kutoka kwa msambazaji, kisha inakuuzia. Bidhaa ni mali ya Pesara hadi zikufikie.',
    'Ukipewa pesa kununua bidhaa kwa niaba ya Pesara, wewe ni wakala (wakil): nunua bidhaa zilizoorodheshwa tu na umpe Pesara risiti ya msambazaji.',
    'Bei imewekwa siku ya kwanza na haitaongezeka kamwe. Hakuna riba.',
    'Kabla ya bidhaa kununuliwa unalipa amana (sehemu ya bei), ada ya huduma, na usajili kama ni oda yako ya kwanza.',
    'Unalipa kila wiki: malipo ya kwanza ni siku 7 baada ya Pesara kulipia bidhaa, kisha kila siku 7. Unaweza kulipa mapema wakati wowote.',
    'Hakuna faini wala ada ya ziada ukichelewa. Kama huwezi kulipa, mwambie Pesara au afisa wako ili mkubaliane mpango mpya.',
    'Ada ya kila mwezi ni KSh 200 kwa akaunti, kumbukumbu na SMS. Hakuna ada nyingine.',
    'Pesara itakutumia vikumbusho kwa SMS na inaweza kumweleza mdhamini wako au mweka hazina wa chama kuhusu malipo yako.',
    'Mzozo ukitokea, mtaongea kwanza, kisha upatanishi, kisha mahakama za Kenya.',
    'Kuandika jina lako na kuweka nambari ya SMS ni sahihi yako, sawa na kusaini kwenye karatasi.',
  ],
  guarantee: [
    'Unamdhamini mwanachama aliyetajwa kwa bei ya bidhaa zake.',
    'Akichelewa kulipa bila kukubaliana mpango mpya na Pesara, Pesara inaweza kukuomba usaidie kulipa kiasi kilichochelewa, hadi bei yote kwa jumla.',
    'Pesara itakujulisha kwa SMS malipo yakichelewa. Hakuna riba, faini wala ada ya ziada.',
    'Udhamini huu unaisha bei ikilipwa yote.',
    'Kuandika jina lako na kuweka nambari ya SMS ni sahihi yako, sawa na kusaini kwenye karatasi.',
  ],
};

/** In Kiswahili, a plain explanation of each clause above the binding English text. */
export function ContractGuide({ kind }: { kind: Contract['kind'] }) {
  const { lang } = useLang();
  const guide = GUIDE_SW[kind];
  if (lang !== 'sw' || !guide) return null;
  return (
    <Card style={{ backgroundColor: colors.yellowSoft }}>
      <Text style={s.rowTitle}>{kind === 'guarantee' ? 'Udhamini huu unasema nini' : 'Mkataba huu unasema nini'}</Text>
      {guide.map((line, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
          <Text style={{ color: colors.ink, fontWeight: '800' }}>{`${i + 1}.`}</Text>
          <Text style={{ flex: 1, color: colors.ink, lineHeight: 21 }}>{line}</Text>
        </View>
      ))}
      <Text style={s.small}>Maelezo haya ni ya kukusaidia kuelewa. Mkataba wa Kiingereza ulio hapa chini ndio unaosainiwa na wenye nguvu ya kisheria. Bei, kiasi na tarehe zako ziko ndani yake.</Text>
    </Card>
  );
}

/** The short version at the top of an agreement: the Kiswahili summary the agreement itself ends with. */
export function ContractSummary({ body }: { body: string }) {
  const i = body.indexOf('KWA UFUPI');
  if (i < 0) return null;
  const text = body.slice(i).split('\n').slice(1).join(' ').trim();
  if (!text) return null;
  return (
    <Card style={{ backgroundColor: colors.yellowSoft }}>
      <Text style={s.rowTitle}>Kwa ufupi</Text>
      <Text style={{ color: colors.ink, fontSize: 17, lineHeight: 25 }}>{text}</Text>
    </Card>
  );
}

export function ContractPaper({ body, collapsible }: { body: string; collapsible?: boolean }) {
  const { t } = useLang();
  const [open, setOpen] = useState(!collapsible);
  if (!open) return <Button label={t('Read the full agreement')} variant="ghost" icon="document-text-outline" onPress={() => setOpen(true)} />;
  return (
    <View style={s.paper}>
      {body.split('\n').map((line, i) => {
        const t = line.trim();
        const heading = t.length > 3 && t === t.toUpperCase() && /[A-Z]/.test(t);
        const title = i === 0;
        return (
          <Text key={i} style={[s.line, heading && s.heading, title && s.title, !t && { height: 8 }]}>{line}</Text>
        );
      })}
    </View>
  );
}

/** Signing panel. `send`/`sign` call the right RPC for the member or the guarantor link. */
export function ContractSign({ contract, send, sign, onSigned }: {
  contract: Contract;
  send: () => Promise<{ error: { message: string } | null }>;
  sign: (name: string, code: string) => Promise<{ error: { message: string } | null }>;
  onSigned: () => void;
}) {
  const { t } = useLang();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (contract.status === 'signed') {
    return (
      <Card style={{ backgroundColor: colors.greenSoft }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={s.sealIcon}><Ionicons name="checkmark-done" size={24} color={colors.yellow} /></View>
          <View style={{ flex: 1 }}>
            <Text style={s.sealTitle}>{t('Signed')}</Text>
            <Text style={s.sealSub}>{`${contract.signed_name} · ${new Date(contract.signed_at!).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' })}`}</Text>
          </View>
        </View>
        {contract.signature_sha256 && <Text style={s.hash}>{t('Seal {hash}…', { hash: contract.signature_sha256.slice(0, 16) })}</Text>}
        {Platform.OS === 'web' && <Button label={t('Download a stamped copy (PDF)')} variant="ghost" icon="download-outline" onPress={() => { downloadContract(contract).catch(() => printContract(contract)); }} />}
      </Card>
    );
  }

  async function sendCode() {
    setError(null); setBusy('send');
    const { error: e } = await send();
    setBusy(null);
    if (e) return setError(e.message);
    flushSms();
    setSent(true);
  }
  async function doSign() {
    setError(null);
    if (!agree) return setError(t('Tick the box to confirm you have read the agreement.'));
    setBusy('sign');
    const { error: e } = await sign(name, code);
    setBusy(null);
    if (e) return setError(e.message);
    flushSms();
    onSigned();
  }

  return (
    <>
      <Heading>{t('Sign')}</Heading>
      <Card>
        <Pressable onPress={() => setAgree(!agree)} accessibilityRole="checkbox" accessibilityState={{ checked: agree }} style={s.agree}>
          <Ionicons name={agree ? 'checkbox' : 'square-outline'} size={24} color={agree ? colors.green : colors.muted} />
          <Text style={s.agreeText}>{contract.kind === 'guarantee' ? t('I have read this guarantee and agree to it.') : contract.kind === 'employment' ? t('I have read this contract and accept the job on these terms.') : t('I have read this agreement and agree to buy the stock on these terms.')}</Text>
        </Pressable>
        <Field label={t('Your full name, as on your ID')} value={name} onChangeText={setName} autoCapitalize="words" />
        {!sent ? (
          <>
            <Body muted>{t('We will send a 6-digit code by SMS to {phone}.', { phone: contract.phone_hint })}</Body>
            <Button label={t('Send me the code')} icon="chatbubble-ellipses-outline" onPress={sendCode} loading={busy === 'send'} />
          </>
        ) : (
          <>
            <Field label={t('Code sent to {phone}', { phone: contract.phone_hint })} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad" placeholder={t('6 digits')} autoComplete="one-time-code" textContentType="oneTimeCode" />
            <Button label={t('Sign the agreement')} variant="accent" icon="create-outline" onPress={doSign} loading={busy === 'sign'} disabled={code.length !== 6 || name.trim().length < 5} />
            <Pressable onPress={sendCode} hitSlop={8}><Text style={s.resend}>{t('Didn’t get it? Send a new code')}</Text></Pressable>
          </>
        )}
        {error && <ErrorText>{error}</ErrorText>}
        <Text style={s.small}>{t('Typing your name and entering the code is your electronic signature. It has the same effect as signing on paper.')}</Text>
      </Card>
    </>
  );
}

type Row = { id: string; kind: 'murabaha' | 'guarantee'; name: string | null; phone: string; status: string };

/** On an order (member, officer or admin): prepares the agreement and guarantees and shows who has signed. */
export function ContractsCard({ requestId, staff }: { requestId: string; staff?: boolean }) {
  const { t } = useLang();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('prepare_contracts', { p_request: requestId });
    if (e) { setError(e.message); return; }
    setRows(data as Row[]);
    flushSms();
  }, [requestId]);
  useEffect(() => { load(); }, [load]);
  if (error) return staff ? <Body muted>{error}</Body> : null;
  if (!rows) return null;
  const own = rows.find((r) => r.kind === 'murabaha');
  return (
    <>
      <Heading>{t('Agreement')}</Heading>
      <Card>
        {rows.map((r) => (
          <Pressable key={r.id} disabled={r.kind !== 'murabaha'} onPress={() => router.push({ pathname: '/contract/[id]', params: { id: r.id } })}
            style={s.row} accessibilityRole={r.kind === 'murabaha' ? 'button' : undefined}>
            <Ionicons name={r.kind === 'murabaha' ? 'document-text-outline' : 'shield-checkmark-outline'} size={22} color={colors.green} />
            <View style={{ flex: 1 }}>
              <Text style={s.rowTitle}>{r.kind === 'murabaha' ? t('Stock agreement') : [t('Guarantee'), r.name ?? r.phone].filter(Boolean).join(' · ')}</Text>
              <Text style={s.rowSub}>{r.kind === 'murabaha' ? (r.name ?? '') : t('Signs from the SMS link sent to their phone')}</Text>
            </View>
            <Pill label={r.status === 'signed' ? t('Signed') : t('Not signed')} tone={r.status === 'signed' ? 'good' : 'warn'} />
          </Pressable>
        ))}
        {own && own.status !== 'signed' && (
          <Button label={staff ? t('Sign now with the client') : t('Read and sign')} icon="create-outline" variant={staff ? 'accent' : undefined}
            onPress={() => router.push({ pathname: '/contract/[id]', params: { id: own.id } })} />
        )}
        {staff && own && own.status !== 'signed' && <Body muted>{t('Do it on your phone, with the client next to you. They get a code by SMS, tell you the code, and you type it with their name. The wholesaler can’t be paid until they sign.')}</Body>}
      </Card>
    </>
  );
}

const s = StyleSheet.create({
  paper: { backgroundColor: '#FFFDF7', borderRadius: radius.lg, padding: 20, gap: 2, borderWidth: 1, borderColor: '#EFE6D2', ...shadow },
  line: { fontSize: 14, lineHeight: 21, color: '#2A2A2A' },
  heading: { fontWeight: '800', color: colors.green, marginTop: 6, letterSpacing: 0.3 },
  title: { fontFamily: fonts.display, fontSize: 18, lineHeight: 24, color: colors.ink, marginTop: 0 },
  agree: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  agreeText: { flex: 1, fontSize: 15, color: colors.ink, lineHeight: 21 },
  resend: { color: colors.green, fontWeight: '700', textAlign: 'center' },
  small: { fontSize: 12, color: colors.muted, lineHeight: 17 },
  sealIcon: { width: 46, height: 46, borderRadius: 15, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' },
  sealTitle: { fontSize: 18, fontFamily: fonts.display, color: colors.ink },
  sealSub: { fontSize: 13, color: colors.muted },
  hash: { fontSize: 11, color: colors.muted, fontFamily: Platform.OS === 'web' ? 'monospace' : undefined },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  rowSub: { fontSize: 12, color: colors.muted },
});

