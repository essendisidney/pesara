import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';

import { ContractGuide, ContractPaper, ContractSummary, ContractSign, type Contract } from '@/components/contract-view';
import { Body, Loading, ScrollScreen } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useT } from '@/lib/i18n';
import { TopChips, TopTitle, TopSkeleton } from '@/components/top';
import { View } from 'react-native';

// The member reads and signs her stock agreement. Officers can open it on the member's phone.
export default function ContractScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const [c, setC] = useState<Contract | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('contracts')
      .select('kind, status, body, signer_name, signer_phone, signed_at, signed_name, body_sha256, signature_sha256').eq('id', id).single();
    if (e || !data) return setError(t('This agreement could not be opened.'));
    const d = data as { kind: Contract['kind']; status: Contract['status']; body: string; signer_name: string | null; signer_phone: string;
      signed_at: string | null; signed_name: string | null; body_sha256: string; signature_sha256: string | null };
    setC({ kind: d.kind, status: d.status, body: d.body, name: d.signer_name, phone_hint: `07••••${d.signer_phone.slice(-3)}`,
      signed_at: d.signed_at, signed_name: d.signed_name, body_sha256: d.body_sha256, signature_sha256: d.signature_sha256 });
  }, [id, t]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (error) return <ScrollScreen title={t('Agreement')}><Body muted>{error}</Body></ScrollScreen>;
  if (!c) return <ScrollScreen title={t('Agreement')} top={<TopSkeleton />}><Loading /></ScrollScreen>;
  return (
    <ScrollScreen title={c.kind === 'guarantee' ? t('Guarantee') : t('Stock agreement')} top={<View style={{ gap: 14 }}>
      <TopTitle icon="document-text-outline" title={c.name ?? t('Agreement')} sub={t('Read it, then sign with the code we SMS you.')} />
      <TopChips items={[c.status === 'signed'
        ? { icon: 'checkmark-circle', label: t('Signed'), done: true }
        : { icon: 'create-outline', label: t('Not signed yet') }]} />
    </View>}>
      <ContractSummary body={c.body} />
      <ContractGuide kind={c.kind} />
      <ContractPaper body={c.body} collapsible />
      <ContractSign contract={c}
        send={async () => (await supabase.rpc('send_contract_code', { p_contract: id }))}
        sign={async (name, code) => (await supabase.rpc('sign_contract', { p_contract: id, p_name: name, p_code: code }))}
        onSigned={load} />
    </ScrollScreen>
  );
}
