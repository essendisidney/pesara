import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Button, Card, Empty, ErrorText, Field, Heading, Pill, Row, ScrollScreen, Segmented } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { friendlyError } from '@/lib/errors';
import { formatKenyanPhone, normalizeKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';
import { formatKsh } from '@/lib/money';
import { useT } from '@/lib/i18n';

type Role = 'member' | 'chair' | 'treasurer' | 'secretary';
type GroupMember = { id: number; full_name: string; phone: string | null; role: Role; member_id: string | null };
type Group = {
  id: string; name: string; area: string | null; officer_phone: string | null; treasurer_name: string | null; treasurer_phone: string | null;
  group_members: GroupMember[];
};
type Line = { member_id: string; member_phone: string; overdue_minor: number; days_late: number; next_due_date: string | null; next_due_minor: number | null; owed_minor: number };
const ROLE_LABEL: Record<Role, string> = { member: 'Member', chair: 'Chair', treasurer: 'Treasurer', secretary: 'Secretary' };

export default function Groups() {
  const t = useT();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // New group
  const [name, setName] = useState('');
  const [area, setArea] = useState('');
  const [tName, setTName] = useState('');
  const [tPhone, setTPhone] = useState('');
  const [busy, setBusy] = useState(false);
  // New member
  const [mName, setMName] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mRole, setMRole] = useState<Role>('member');

  // Each group's payments on one screen: what every member owes, who is late, and what is due next.
  const [lines, setLines] = useState<Line[]>([]);
  const load = useCallback(() => Promise.all([
    supabase.from('member_groups')
      .select('id, name, area, officer_phone, treasurer_name, treasurer_phone, group_members(id, full_name, phone, role, member_id)')
      .order('name').then(({ data }) => setGroups((data as Group[]) ?? [])),
    supabase.rpc('repayment_watchlist').then(({ data }) => setLines((data as Line[]) ?? [])),
  ]), []);
  const lineOf = (m: GroupMember) => lines.filter((l) => (m.member_id && l.member_id === m.member_id) || (m.phone && l.member_phone === m.phone));
  const sumOf = (g: Group) => {
    const ls = g.group_members.flatMap(lineOf);
    return { owed: ls.reduce((a, l) => a + Number(l.owed_minor), 0), late: ls.filter((l) => Number(l.overdue_minor) > 0).length, lateMinor: ls.reduce((a, l) => a + Number(l.overdue_minor), 0) };
  };
  const all = (groups ?? []).map(sumOf).reduce((a, x) => ({ owed: a.owed + x.owed, late: a.late + x.late }), { owed: 0, late: 0 });
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function createGroup() {
    setError(null);
    const tp = tPhone.trim() ? normalizeKenyanPhone(tPhone) : null;
    if (tPhone.trim() && !tp) return setError(t('Enter the treasurer’s Kenyan mobile number, or leave it empty.'));
    setBusy(true);
    const { data, error: e } = await supabase.rpc('save_group', { p_id: null, p_name: name, p_area: area, p_treasurer_name: tName || null, p_treasurer_phone: tp });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setName(''); setArea(''); setTName(''); setTPhone('');
    await load();
    setOpen(data as string);
  }

  async function addMember(g: Group) {
    setError(null);
    const p = mPhone.trim() ? normalizeKenyanPhone(mPhone) : null;
    if (mPhone.trim() && !p) return setError(t('Enter a Kenyan mobile number, or leave it empty.'));
    setBusy(true);
    const { error: e } = await supabase.rpc('add_group_member', { p_group: g.id, p_name: mName, p_phone: p, p_role: mRole });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setMName(''); setMPhone(''); setMRole('member');
    load();
  }

  function remove(m: GroupMember) {
    confirmAction(t('Remove from the group?'), t('{name} will no longer be listed in this group.', { name: m.full_name }), t('Remove'), async () => {
      const { error: e } = await supabase.rpc('remove_group_member', { p_id: m.id });
      if (e) setError(e.message); else load();
    });
  }

  return (
    <ScrollScreen title={t('Groups')} onRefresh={load}
      top={<View style={{ gap: 2 }}>
        <Text style={{ color: '#F8F6EF', fontFamily: fonts.figure, fontSize: 52, lineHeight: 56 }}>{String(groups?.length ?? 0)}</Text>
        <Text style={{ color: '#9FC4B9', fontSize: 15 }}>{t('groups · {owed} owed · {late} late', { owed: formatKsh(all.owed), late: all.late })}</Text>
      </View>}>
      {groups && groups.length === 0 && <Empty icon="people-outline" title={t('No groups yet')} body={t('Add the first group below.')} />}
      {groups?.map((g) => {
        const on = open === g.id;
        const onApp = g.group_members.filter((m) => m.member_id).length;
        return (
          <Card key={g.id}>
            <Pressable onPress={() => setOpen(on ? null : g.id)} accessibilityRole="button" style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontWeight: '800', fontSize: 16, color: colors.ink }}>{g.name}</Text>
                <Pill label={t('{n} members', { n: g.group_members.length })} tone="neutral" />
              </View>
              {(() => { const x = sumOf(g); return x.owed > 0 ? (
                <Text style={{ color: x.late ? colors.danger : colors.muted, fontWeight: '700' }}>
                  {x.late ? t('{owed} owed · {n} late ({late})', { owed: formatKsh(x.owed), n: x.late, late: formatKsh(x.lateMinor) }) : t('{owed} owed · all on time', { owed: formatKsh(x.owed) })}
                </Text>) : null; })()}
              <Body muted>{[g.area, g.officer_phone ? t('Officer {phone}', { phone: formatKenyanPhone(g.officer_phone) }) : null, t('{n} on the app', { n: onApp })].filter(Boolean).join(' · ')}</Body>
            </Pressable>
            {on && (
              <View style={{ gap: 10 }}>
                <Button label={t('Collect for this group')} variant="accent" icon="cash-outline" onPress={() => router.push({ pathname: '/officer/collect', params: { group: g.id } })} />
                {g.treasurer_name && <Row label={t('Treasurer')} value={`${g.treasurer_name}${g.treasurer_phone ? ' · ' + formatKenyanPhone(g.treasurer_phone) : ''}`} />}
                {g.group_members.map((m) => (
                  <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '700', color: colors.ink }}>{m.full_name}{m.role !== 'member' ? ` · ${t(ROLE_LABEL[m.role])}` : ''}</Text>
                      <Body muted>{m.phone ? formatKenyanPhone(m.phone) : t('No phone yet')}{m.member_id ? ` · ${t('on the app')}` : ''}</Body>
                      {lineOf(m).map((l, k) => Number(l.overdue_minor) > 0
                        ? <Text key={k} style={{ color: colors.danger, fontWeight: '700', fontSize: 13 }}>{t('{amount} late · {n} days', { amount: formatKsh(l.overdue_minor), n: l.days_late })}</Text>
                        : <Text key={k} style={{ color: colors.muted, fontSize: 13 }}>{l.next_due_date ? t('Next {amount} on {date}', { amount: formatKsh(l.next_due_minor ?? 0), date: l.next_due_date }) : t('{amount} owed', { amount: formatKsh(l.owed_minor) })}</Text>)}
                    </View>
                    <Pressable onPress={() => remove(m)} accessibilityRole="button" accessibilityLabel={t('Remove {name}', { name: m.full_name })} hitSlop={10}>
                      <Text style={{ color: colors.muted, fontWeight: '700' }}>{t('Remove')}</Text>
                    </Pressable>
                  </View>
                ))}
                <Heading>{t('Add a member')}</Heading>
                <Field label={t('Full name')} value={mName} onChangeText={setMName} />
                <Field label={t('Phone (optional)')} value={mPhone} onChangeText={setMPhone} keyboardType="phone-pad" placeholder="0712 345 678" />
                <Segmented label={t('Role')} value={mRole} onChange={setMRole} options={(Object.keys(ROLE_LABEL) as Role[]).map((r) => ({ value: r, label: t(ROLE_LABEL[r]) }))} />
                {error && <ErrorText>{error}</ErrorText>}
                <Button label={t('Add to group')} icon="person-add-outline" onPress={() => addMember(g)} loading={busy} />
              </View>
            )}
          </Card>
        );
      })}

      <Heading>{t('New group')}</Heading>
      <Card>
        <Field label={t('Group name')} value={name} onChangeText={setName} placeholder={t('e.g. Kamila')} />
        <Field label={t('Area')} value={area} onChangeText={setArea} placeholder={t('e.g. Likoni')} />
        <Field label={t('Treasurer’s name (optional)')} value={tName} onChangeText={setTName} />
        <Field label={t('Treasurer’s phone (optional)')} value={tPhone} onChangeText={setTPhone} keyboardType="phone-pad" />
        {error && !open && <ErrorText>{error}</ErrorText>}
        <Button label={t('Create group')} onPress={createGroup} loading={busy && !open} />
      </Card>
    </ScrollScreen>
  );
}
