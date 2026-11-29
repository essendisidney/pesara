import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Text } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Loading, Row, ScrollScreen } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { formatDate, formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import type { Duka } from '@/lib/types';
import { colors } from '@/theme';

type Member = {
  id: string; phone: string; full_name: string | null; national_id: string | null; date_of_birth: string | null;
  id_front_path: string | null; id_back_path: string | null; selfie_path: string | null;
  status: string; submitted_at: string | null; consent_version: string | null;
};

export default function ReviewMember() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [m, setM] = useState<Member | null>(null);
  const [duka, setDuka] = useState<Duka | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('profiles').select('*').eq('id', id).single();
      const member = data as Member;
      setM(member);
      const { data: d } = await supabase.from('dukas').select('*').eq('owner_id', id).maybeSingle();
      setDuka(d as Duka | null);
      const paths = [member.id_front_path, member.id_back_path, member.selfie_path].filter(Boolean) as string[];
      if (paths.length) {
        // Links expire after 10 minutes so ID photos are never left exposed.
        const { data: signed } = await supabase.storage.from('kyc').createSignedUrls(paths, 600);
        setUrls(Object.fromEntries((signed ?? []).flatMap((s) => (s.path && s.signedUrl ? [[s.path, s.signedUrl]] : []))));
      }
    })();
  }, [id]);

  async function decide(decision: 'approve' | 'more_info' | 'reject') {
    setError(null);
    setBusy(decision);
    const { error: e } = await supabase.rpc('review_member', { p_member: id, p_decision: decision, p_note: note });
    setBusy(null);
    if (e) return setError(friendlyError(e));
    router.back();
  }

  if (!m) return <ScrollScreen title="Review member"><Loading /></ScrollScreen>;

  const photo = (path: string | null, label: string) => (
    <Card key={label}>
      <Text style={{ fontWeight: '700', color: colors.ink }}>{label}</Text>
      {path && urls[path] ? (
        <Image source={{ uri: urls[path] }} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 12 }} resizeMode="contain" />
      ) : (
        <Body muted>Not uploaded</Body>
      )}
    </Card>
  );

  return (
    <ScrollScreen title="Review member">
      <Card>
        <Row label="Name" value={m.full_name ?? '—'} />
        <Row label="Phone" value={formatKenyanPhone(m.phone)} />
        <Row label="ID number" value={m.national_id ?? '—'} />
        <Row label="Date of birth" value={formatDate(m.date_of_birth)} />
        <Row label="Submitted" value={formatDate(m.submitted_at)} />
        <Row label="Data consent" value={m.consent_version ?? 'No'} />
      </Card>
      {photo(m.id_front_path, 'ID front')}
      {photo(m.id_back_path, 'ID back')}
      {photo(m.selfie_path, 'Selfie (compare with the ID photo)')}
      {duka && (
        <>
          <Heading>Duka</Heading>
          <Card>
            <Row label="Name" value={duka.name} />
            <Row label="Sells" value={duka.business_type} />
            <Row label="Location" value={`${duka.town}, ${duka.county}`} />
            <Row label="Years running" value={String(duka.years_operating)} />
            <Row label="Daily sales" value={formatKsh(duka.daily_sales_minor)} />
            <Row label="Till" value={duka.till_number ?? '—'} />
            <Row label="Main supplier" value={duka.main_supplier ?? '—'} />
          </Card>
        </>
      )}
      {m.status === 'under_review' ? (
        <>
          <Heading>Decision</Heading>
          <Field label="Note to the member (needed to reject or ask for more)" value={note} onChangeText={setNote} multiline />
          {error && <ErrorText>{error}</ErrorText>}
          <Button label="Approve" onPress={() => decide('approve')} loading={busy === 'approve'} />
          <Button label="Ask for better photos or details" variant="ghost" onPress={() => decide('more_info')} loading={busy === 'more_info'} />
          <Button label="Reject" variant="ghost" onPress={() => decide('reject')} loading={busy === 'reject'} />
        </>
      ) : (
        <Body muted>Status: {m.status}</Body>
      )}
    </ScrollScreen>
  );
}
