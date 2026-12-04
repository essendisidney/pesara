import { TopSkeleton } from '@/components/top';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { H, Hero } from '@/components/premium';

import { Body, Button, Card, ErrorText, Field, Heading, Loading, Pill, Row, ScrollScreen, Segmented, goBack } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { formatDate, formatKsh } from '@/lib/money';
import { formatKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import type { Duka, MemberFee } from '@/lib/types';
import { colors } from '@/theme';

type Member = {
  id: string; phone: string; full_name: string | null; national_id: string | null; date_of_birth: string | null;
  id_front_path: string | null; id_back_path: string | null; selfie_path: string | null;
  status: string; submitted_at: string | null; consent_version: string | null; member_no: string | null; passbook_no: string | null;
  role: string; registered_by: string | null;
};
type Method = 'cash' | 'bank' | 'mpesa';

export default function ReviewMember() {
  const { profile } = useAuth();
  const finance = profile?.role === 'admin';
  const { id } = useLocalSearchParams<{ id: string }>();
  const [m, setM] = useState<Member | null>(null);
  const [duka, setDuka] = useState<Duka | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [starter, setStarter] = useState<MemberFee | null>(null);
  const [feeRef, setFeeRef] = useState('');
  const [feeMethod, setFeeMethod] = useState<Method>('cash');
  const [passbook, setPassbook] = useState('');
  const [tick, setTick] = useState(0);
  const [officerName, setOfficerName] = useState<string | null>(null);
  const [work, setWork] = useState<{ member_type: string; details: Record<string, string | number | null> } | null>(null);

  useEffect(() => {
    (async () => {
      const { data: f } = await supabase.from('member_fees').select('*').eq('member_id', id).eq('kind', 'registration').maybeSingle();
      setStarter(f as MemberFee | null);
      const { data } = await supabase.from('profiles').select('*').eq('id', id).single();
      const member = data as Member;
      setM(member);
      if (member.registered_by) {
        const { data: o } = await supabase.from('profiles').select('full_name, phone').eq('id', member.registered_by).single();
        const off = o as { full_name: string | null; phone: string } | null;
        setOfficerName(off ? off.full_name ?? formatKenyanPhone(off.phone) : null);
      }
      const { data: d } = await supabase.from('dukas').select('*').eq('owner_id', id).maybeSingle();
      setDuka(d as Duka | null);
      const { data: w } = await supabase.from('member_work').select('member_type, details').eq('member_id', id).maybeSingle();
      setWork(w as typeof work);
      const paths = [member.id_front_path, member.id_back_path, member.selfie_path].filter(Boolean) as string[];
      if (paths.length) {
        // Links expire after 10 minutes so ID photos are never left exposed.
        const { data: signed } = await supabase.storage.from('kyc').createSignedUrls(paths, 600);
        setUrls(Object.fromEntries((signed ?? []).flatMap((s) => (s.path && s.signedUrl ? [[s.path, s.signedUrl]] : []))));
      }
    })();
  }, [id, tick]);

  async function act(name: string, fn: string, args: Record<string, unknown>) {
    setError(null);
    setBusy(name);
    const { error: e } = await supabase.rpc(fn, args);
    setBusy(null);
    if (e) return setError(friendlyError(e));
    setFeeRef('');
    setTick((t) => t + 1);
  }

  async function decide(decision: 'approve' | 'more_info' | 'reject') {
    setError(null);
    setBusy(decision);
    const { error: e } = await supabase.rpc('review_member', { p_member: id, p_decision: decision, p_note: note });
    setBusy(null);
    if (e) return setError(friendlyError(e));
    goBack();
  }

  if (!m) return <ScrollScreen title="Review member" top={<TopSkeleton />}><Loading /></ScrollScreen>;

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
    <ScrollScreen title="Review member"
      top={<View style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: H.cream, fontSize: 24, fontWeight: '800' }} numberOfLines={2}>{m.full_name ?? 'No name'}</Text>
            <Text style={{ color: H.soft, fontSize: 14 }}>{`${formatKenyanPhone(m.phone)} · ID ${m.national_id ?? '—'}`}</Text>
          </View>
          <View style={{ backgroundColor: m.status === 'active' ? H.gold : 'rgba(255,255,255,0.12)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
            <Text style={{ color: m.status === 'active' ? H.bg : H.cream, fontWeight: '800', fontSize: 13 }}>
              {({ active: 'Active', under_review: 'To review', pending_kyc: 'Not finished', rejected: 'Rejected', suspended: 'Suspended' } as Record<string, string>)[m.status] ?? m.status}
            </Text>
          </View>
        </View>
        {m.member_no && <Text style={{ color: H.gold, fontSize: 22, fontWeight: '800', letterSpacing: 1 }}>{m.member_no}</Text>}
        <Text style={{ color: H.soft, fontSize: 13.5 }}>{officerName ? `Registered by field officer ${officerName}` : 'Registered themselves'}</Text>
      </View>}>

      <Heading>Ready to approve?</Heading>
      <Card>
        {[
          { ok: !!m.id_front_path && !!m.id_back_path, label: 'ID photos, front and back' },
          { ok: !!m.selfie_path, label: 'Selfie' },
          { ok: !!m.national_id && !!m.date_of_birth, label: 'ID number and date of birth' },
          { ok: !!m.consent_version, label: 'Data consent' },
          { ok: !!duka || !!work, label: 'Shop or work details' },
          { ok: !!starter && starter.status !== 'due', label: starter?.status === 'due' ? `Registration ${formatKsh(starter.amount_minor)} not paid yet` : 'Registration paid' },
        ].map((x) => (
          <View key={x.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
            <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: x.ok ? colors.yellow : colors.dangerSoft }}>
              <Ionicons name={x.ok ? 'checkmark' : 'close'} size={15} color={x.ok ? colors.green : colors.danger} />
            </View>
            <Text style={{ color: x.ok ? colors.ink : colors.danger, fontSize: 15, fontWeight: x.ok ? '500' : '700' }}>{x.label}</Text>
          </View>
        ))}
      </Card>
      {m.status === 'under_review' && (
        <>
          <Field label="Note to the member (needed to reject or ask for more)" value={note} onChangeText={setNote} multiline />
          <Button label="Approve" onPress={() => decide('approve')} loading={busy === 'approve'} />
          <Button label="Ask for better photos or details" variant="ghost" onPress={() => decide('more_info')} loading={busy === 'more_info'} />
          <Button label="Reject" variant="ghost" onPress={() => decide('reject')} loading={busy === 'reject'} />
        </>
      )}

      <Heading>Details</Heading>
      <Card>
        <Row label="Date of birth" value={formatDate(m.date_of_birth)} />
        <Row label="Submitted" value={formatDate(m.submitted_at)} />
        <Row label="Data consent" value={m.consent_version ?? 'No'} />
      </Card>
      {photo(m.id_front_path, 'ID front')}
      {photo(m.id_back_path, 'ID back')}
      {photo(m.selfie_path, 'Selfie (compare with the ID photo)')}
      {work && (
        <>
          <Heading>{({ rider: 'Rider', trader: 'Trader', chama: 'Chama member' } as Record<string, string>)[work.member_type] ?? 'Work'}</Heading>
          <Card>
            {Object.entries(work.details).filter(([, v]) => v != null && v !== '').map(([k, v]) => (
              <Row key={k}
                label={({ vehicle: 'Vehicle', ownership: 'Vehicle is', stage: 'Stage', stage_chair: 'Stage chair', daily_earnings_minor: 'Daily earnings',
                  years: 'Years', goods: 'Sells', market: 'Market', daily_sales_minor: 'Daily sales', chama_name: 'Chama', treasurer_name: 'Treasurer',
                  treasurer_phone: 'Treasurer phone', monthly_saving_minor: 'Saves a month', months_saving: 'Months saved', occupation: 'Work',
                  county: 'County', town: 'Town' } as Record<string, string>)[k] ?? k}
                value={k.endsWith('_minor') ? formatKsh(Number(v)) : k === 'treasurer_phone' ? formatKenyanPhone(String(v))
                  : k === 'ownership' ? ({ own: 'Owned', rent: 'Rented', paying: 'Still paying' } as Record<string, string>)[String(v)] ?? String(v) : String(v)} />
            ))}
          </Card>
        </>
      )}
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
      <Heading>Registration</Heading>
      <Card>
        {starter ? (
          <>
            {starter.breakdown.map((b, k) => <Row key={k} label={b.label} value={formatKsh(b.amount_minor)} />)}
            <Row label="Total" value={formatKsh(starter.amount_minor)} strong />
            <Pill label={starter.status === 'due' ? 'Not paid yet' : starter.status === 'paid' ? `Paid · ${starter.reference}` : 'Waived'}
              tone={starter.status === 'due' ? 'warn' : 'good'} />
          </>
        ) : (
          <Body muted>Created when the member submits their details.</Body>
        )}
      </Card>
      {starter?.status === 'due' && finance && (
        <>
          <Body muted>For cash or bank payments only.</Body>
          <Segmented<Method> label="Method" options={[{ value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Bank' }, { value: 'mpesa', label: 'M-Pesa (manual)' }]} value={feeMethod} onChange={setFeeMethod} />
          <Field label="Receipt / reference (or reason to waive)" value={feeRef} onChangeText={setFeeRef} autoCapitalize="characters" />
          <Button label="Record registration received" variant="ghost" loading={busy === 'fee'}
            onPress={() => act('fee', 'record_fee_payment', { p_fee: starter.id, p_amount_minor: starter.amount_minor, p_reference: feeRef.trim(), p_method: feeMethod })} />
          <Button label="Waive" variant="ghost" loading={busy === 'waive'}
            onPress={() => act('waive', 'waive_fee', { p_fee: starter.id, p_reason: feeRef.trim() })} />
        </>
      )}

      <Heading>Passbook</Heading>
      <Card>
        <Row label="Member number" value={m.member_no ?? 'Given on approval'} />
        <Row label="Passbook number" value={m.passbook_no ?? 'Not issued'} />
      </Card>
      <Field label="Passbook number" value={passbook} onChangeText={setPassbook} autoCapitalize="characters" placeholder="e.g. PB-000123" />
      <Button label="Save passbook number" variant="ghost" loading={busy === 'passbook'}
        onPress={() => act('passbook', 'set_passbook_no', { p_member: id, p_passbook_no: passbook })} />

      {m.role !== 'admin' && m.role !== 'operations' && (
        <>
          <Heading>Role</Heading>
          <Body muted>{m.role === 'officer' ? 'This person is a field officer and can register members.' : 'Field officers can register members on their phone.'}</Body>
          <Button label={m.role === 'officer' ? 'Remove field officer role' : 'Make field officer'} variant="ghost" loading={busy === 'role'}
            onPress={() => act('role', 'set_member_role', { p_member: id, p_role: m.role === 'officer' ? 'member' : 'officer' })} />
        </>
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </ScrollScreen>
  );
}
