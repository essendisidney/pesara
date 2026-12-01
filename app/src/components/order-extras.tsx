// On an order: the wholesaler receipt that proves the stock sale, and writing off an order that won't be paid.
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useState } from 'react';
import { Image, Linking, Platform, Pressable, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Pill, Row, Segmented } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { formatDate, formatKsh, shillingsToMinor } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { photoBody, type PickedPhoto } from '@/lib/upload';
import { colors } from '@/theme';

type Kind = 'wholesaler' | 'agent' | 'delivery' | 'other';
type Receipt = { id: string; kind: Kind; photo_path: string | null; note: string | null; amount_minor: number | null; uploaded_at: string; url?: string };

const KIND_LABEL: Record<Kind, string> = {
  wholesaler: 'Wholesaler receipt',
  agent: 'Receipt from the member (bought as agent)',
  delivery: 'Delivery note',
  other: 'Other proof',
};

export function ReceiptsCard({ requestId, onChange }: { requestId: string; onChange?: () => void }) {
  const [list, setList] = useState<Receipt[]>([]);
  const [kind, setKind] = useState<Kind>('wholesaler');
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [picked, setPicked] = useState<PickedPhoto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from('order_receipts').select('*').eq('request_id', requestId).order('uploaded_at');
    const rows = (data as Receipt[]) ?? [];
    const paths = rows.map((r) => r.photo_path).filter(Boolean) as string[];
    if (paths.length) {
      const { data: signed } = await supabase.storage.from('receipts').createSignedUrls(paths, 600);
      for (const r of rows) r.url = signed?.find((s) => s.path === r.photo_path)?.signedUrl ?? undefined;
    }
    setList(rows);
  }, [requestId]);
  useEffect(() => { load(); }, [load]);

  async function pick(camera: boolean) {
    setError(null);
    if (camera && Platform.OS !== 'web') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return setError('Allow camera access in your phone settings.');
    }
    const result = camera && Platform.OS !== 'web'
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.6 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6 });
    if (!result.canceled) { setPhoto(result.assets[0].uri); setPicked(result.assets[0]); }
  }

  async function save() {
    setError(null);
    const amt = amount.trim() ? shillingsToMinor(amount) : null;
    if (amount.trim() && amt == null) return setError('Enter the amount in shillings, or leave it empty.');
    if (!photo && note.trim().length < 3) return setError('Add a photo of the receipt, or describe it.');
    setBusy(true);
    try {
      let path: string | null = null;
      if (photo) {
        let body: Blob | ArrayBuffer;
        try { body = await photoBody(picked ?? { uri: photo }); } catch { throw new Error('Could not read the photo. Take it again.'); }
        path = `${requestId}/${kind}-${Date.now()}.jpg`;
        const { error: up } = await supabase.storage.from('receipts').upload(path, body, { contentType: 'image/jpeg', upsert: false });
        if (up) throw new Error('Could not upload the photo. Check your connection and try again.');
      }
      const { error: e } = await supabase.rpc('add_order_receipt', { p_request: requestId, p_kind: kind, p_photo_path: path, p_note: note.trim() || null, p_amount_minor: amt });
      if (e) throw new Error(e.message);
      setPhoto(null); setPicked(null); setNote(''); setAmount('');
      await load();
      onChange?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Heading>Proof of the stock sale</Heading>
      <Card>
        {list.length === 0
          ? <Pill label="No receipt yet. Needed to show this was a stock sale" tone="warn" />
          : list.map((r) => (
            <View key={r.id} style={{ gap: 6 }}>
              <Row label={`${KIND_LABEL[r.kind]} · ${formatDate(r.uploaded_at)}`} value={r.amount_minor ? formatKsh(r.amount_minor) : ''} />
              {r.note ? <Body muted>{r.note}</Body> : null}
              {r.url ? (
                <Pressable onPress={() => Linking.openURL(r.url!)} accessibilityRole="link" accessibilityLabel="Open receipt photo">
                  <Image source={{ uri: r.url }} style={{ width: '100%', height: 180, borderRadius: 14, backgroundColor: colors.fill }} resizeMode="contain" />
                </Pressable>
              ) : null}
            </View>
          ))}
        <Segmented label="Add" value={kind} onChange={setKind}
          options={(Object.keys(KIND_LABEL) as Kind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}><Button label={photo ? 'Retake photo' : 'Take photo'} variant="ghost" icon="camera-outline" onPress={() => pick(true)} /></View>
          <View style={{ flex: 1 }}><Button label="Choose photo" variant="ghost" icon="image-outline" onPress={() => pick(false)} /></View>
        </View>
        {photo && <Image source={{ uri: photo }} style={{ width: '100%', height: 160, borderRadius: 14 }} resizeMode="contain" />}
        <Field label="Note (optional with a photo)" value={note} onChangeText={setNote} placeholder="e.g. Bidco Eastleigh receipt no. 4471" />
        <Field label="Amount on the receipt, KSh (optional)" value={amount} onChangeText={setAmount} keyboardType="number-pad" />
        {error && <ErrorText>{error}</ErrorText>}
        <Button label="Save proof" onPress={save} loading={busy} />
      </Card>
    </>
  );
}

export function WriteOffCard({ requestId, owed, onDone }: { requestId: string; owed: number; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function writeOff() {
    setError(null);
    if (reason.trim().length < 5) return setError('Say why it is being written off.');
    confirmAction('Write off this order?', `${formatKsh(owed)} will be recorded as a loss and reminders stop. The member can't take new stock until finance clears it. This can't be undone.`, 'Write off', async () => {
      setBusy(true);
      const { error: e } = await supabase.rpc('write_off_order', { p_request: requestId, p_reason: reason.trim() });
      setBusy(false);
      if (e) return setError(e.message);
      onDone();
    });
  }
  return (
    <>
      <Heading>Write off</Heading>
      <Card>
        <Body muted>{`Only when ${formatKsh(owed)} will not be paid back: the member can't be reached, or there is a court or death case.`}</Body>
        <Field label="Reason" value={reason} onChangeText={setReason} placeholder="e.g. moved away, phone off for 60 days" />
        {error && <ErrorText>{error}</ErrorText>}
        <Button label={`Write off ${formatKsh(owed)}`} variant="ghost" icon="close-circle-outline" onPress={writeOff} loading={busy} />
      </Card>
    </>
  );
}


