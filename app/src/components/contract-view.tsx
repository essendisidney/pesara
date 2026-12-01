// Reading and signing an agreement: the full text on a paper card, then name + SMS code.
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Pill } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius, shadow } from '@/theme';

export type Contract = {
  kind: 'murabaha' | 'guarantee'; status: 'pending' | 'signed' | 'void'; body: string; name: string | null;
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

export function ContractPaper({ body }: { body: string }) {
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
            <Text style={s.sealTitle}>Signed</Text>
            <Text style={s.sealSub}>{`${contract.signed_name} · ${new Date(contract.signed_at!).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' })}`}</Text>
          </View>
        </View>
        {contract.signature_sha256 && <Text style={s.hash}>{`Seal ${contract.signature_sha256.slice(0, 16)}…`}</Text>}
        {Platform.OS === 'web' && <Button label="Save or print a copy (PDF)" variant="ghost" icon="print-outline" onPress={() => printContract(contract)} />}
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
    if (!agree) return setError('Tick the box to confirm you have read the agreement.');
    setBusy('sign');
    const { error: e } = await sign(name, code);
    setBusy(null);
    if (e) return setError(e.message);
    flushSms();
    onSigned();
  }

  return (
    <>
      <Heading>Sign</Heading>
      <Card>
        <Pressable onPress={() => setAgree(!agree)} accessibilityRole="checkbox" accessibilityState={{ checked: agree }} style={s.agree}>
          <Ionicons name={agree ? 'checkbox' : 'square-outline'} size={24} color={agree ? colors.green : colors.muted} />
          <Text style={s.agreeText}>{contract.kind === 'guarantee' ? 'I have read this guarantee and agree to it.' : 'I have read this agreement and agree to buy the stock on these terms.'}</Text>
        </Pressable>
        <Field label="Your full name, as on your ID" value={name} onChangeText={setName} autoCapitalize="words" />
        {!sent ? (
          <>
            <Body muted>{`We will send a 6-digit code by SMS to ${contract.phone_hint}.`}</Body>
            <Button label="Send me the code" icon="chatbubble-ellipses-outline" onPress={sendCode} loading={busy === 'send'} />
          </>
        ) : (
          <>
            <Field label={`Code sent to ${contract.phone_hint}`} value={code} onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad" placeholder="6 digits" autoComplete="one-time-code" textContentType="oneTimeCode" />
            <Button label="Sign the agreement" variant="accent" icon="create-outline" onPress={doSign} loading={busy === 'sign'} disabled={code.length !== 6 || name.trim().length < 5} />
            <Pressable onPress={sendCode} hitSlop={8}><Text style={s.resend}>Didn’t get it? Send a new code</Text></Pressable>
          </>
        )}
        {error && <ErrorText>{error}</ErrorText>}
        <Text style={s.small}>Typing your name and entering the code is your electronic signature. It has the same effect as signing on paper.</Text>
      </Card>
    </>
  );
}

type Row = { id: string; kind: 'murabaha' | 'guarantee'; name: string | null; phone: string; status: string };

/** On an order (member, officer or admin): prepares the agreement and guarantees and shows who has signed. */
export function ContractsCard({ requestId, staff }: { requestId: string; staff?: boolean }) {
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
      <Heading>Agreement</Heading>
      <Card>
        {rows.map((r) => (
          <Pressable key={r.id} disabled={r.kind !== 'murabaha'} onPress={() => router.push({ pathname: '/contract/[id]', params: { id: r.id } })}
            style={s.row} accessibilityRole={r.kind === 'murabaha' ? 'button' : undefined}>
            <Ionicons name={r.kind === 'murabaha' ? 'document-text-outline' : 'shield-checkmark-outline'} size={22} color={colors.green} />
            <View style={{ flex: 1 }}>
              <Text style={s.rowTitle}>{r.kind === 'murabaha' ? 'Stock agreement' : `Guarantee · ${r.name ?? r.phone}`}</Text>
              <Text style={s.rowSub}>{r.kind === 'murabaha' ? (r.name ?? '') : 'Signs from the SMS link sent to their phone'}</Text>
            </View>
            <Pill label={r.status === 'signed' ? 'Signed' : 'Not signed'} tone={r.status === 'signed' ? 'good' : 'warn'} />
          </Pressable>
        ))}
        {own && own.status !== 'signed' && (
          <Button label={staff ? 'Open the agreement on the member’s phone' : 'Read and sign'} icon="create-outline"
            onPress={() => router.push({ pathname: '/contract/[id]', params: { id: own.id } })} />
        )}
        {staff && own && own.status !== 'signed' && <Body muted>The wholesaler can’t be paid until the member signs.</Body>}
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

