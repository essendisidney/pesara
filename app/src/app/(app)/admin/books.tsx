// The books, for finance: match the KCB statement, place payments that came in with no member, correct the
// books by hand, and close the month. Every action posts a new balanced entry; nothing is edited or deleted.
import { Redirect, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Pill, Row, ScrollScreen, Segmented } from '@/components/ui';
import { Chip, H, shillings } from '@/components/premium';
import { BigMoney } from '@/components/fx';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { formatDate, formatKsh } from '@/lib/money';
import { readStatement } from '@/lib/statement';
import { supabase } from '@/lib/supabase';
import { colors, fonts } from '@/theme';

type View_ = 'bank' | 'nomember' | 'fix' | 'close';
type Account = { code: string; name: string; type: string; balance_minor: number };
type SortLine = { id: number; date: string; description: string; ref: string | null; in_minor: number; out_minor: number };
type BookLine = { line_id: number; date: string; memo: string; in_minor: number; out_minor: number };
type Rec = {
  from: string; to: string; statement_balance_minor: number | null; statement_balance_date: string | null; book_balance_minor: number;
  counts: Record<string, number> | null; to_sort: SortLine[]; books_only: BookLine[];
};
type NoMember = { entry_id: string; date: string; memo: string; amount_minor: number; left_minor: number; account: string };
type Correction = { id: string; memo: string; posted_at: string; by: string | null; kind: string; reversed: boolean;
  lines: { code: string; name: string; debit_minor: number; credit_minor: number }[] };
type Check = { key: string; ok: boolean; hard: boolean; label: string };
type MonthCheck = { month: string; closed: boolean; can_close: boolean; month_over: boolean; checks: Check[]; profit: { income_minor: number; costs_minor: number } };

const shillingsToMinor = (s: string) => {
  const n = Number(s.replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

export default function Books() {
  const { profile } = useAuth();
  if (profile && profile.role !== 'admin') return <Redirect href="/" />;
  return <BooksScreen />;
}

function BooksScreen() {
  const { view: start } = useLocalSearchParams<{ view?: string }>();
  const [view, setView] = useState<View_>((start as View_) || 'bank');
  useEffect(() => { if (start) setView(start as View_); }, [start]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [rec, setRec] = useState<Rec | null>(null);
  const [recError, setRecError] = useState<string | null>(null);
  const [noMember, setNoMember] = useState<number | null>(null);
  const loadAll = useCallback(() => {
    supabase.rpc('company_accounts').then(({ data }) => setAccounts((data as Account[]) ?? []));
    supabase.rpc('bank_reconciliation', {}).then(({ data, error: e }) => { setRecError(e ? friendlyError(e) : null); if (!e) setRec(data as Rec); });
    supabase.rpc('unmatched_payments').then(({ data }) => setNoMember(((data as unknown[]) ?? []).length));
  }, []);
  useFocusEffect(useCallback(() => { loadAll(); }, [loadAll]));

  const bal = (code: string) => Number(accounts.find((a) => a.code === code)?.balance_minor ?? 0);
  const diff = rec && rec.statement_balance_minor != null ? rec.statement_balance_minor - rec.book_balance_minor : null;
  const toSort = rec?.to_sort.length ?? 0;
  const tile = (label: string, value: string, lime: boolean, onPress?: () => void) => (
    <Pressable accessibilityRole="button" disabled={!onPress} onPress={onPress}
      style={({ pressed }) => ({ flex: 1, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12, gap: 2, backgroundColor: lime ? H.gold : 'rgba(0,0,0,0.18)', opacity: pressed ? 0.9 : 1 })}>
      <Text style={{ fontFamily: fonts.figure, fontSize: 20, color: lime ? H.bg : H.cream }} numberOfLines={1}>{value}</Text>
      <Text style={{ fontSize: 12, color: lime ? H.bg : H.soft }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );

  return (
    <ScrollScreen title="The books" onRefresh={loadAll}
      top={accounts.length > 0 ? (
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ color: H.soft, fontSize: 14 }}>In KCB, by the books</Text>
            {diff != null && (
              <Text style={{ fontSize: 12.5, fontWeight: '800', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, overflow: 'hidden',
                color: diff === 0 ? H.bg : '#FFFFFF', backgroundColor: diff === 0 ? H.gold : 'rgba(179,38,30,0.85)' }}>
                {diff === 0 ? 'Matches KCB' : `KCB ${diff > 0 ? '+' : '−'}${formatKsh(Math.abs(diff))}`}
              </Text>
            )}
          </View>
          <BigMoney minor={bal('1100')} size={46} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {tile('To sort', String(toSort), toSort > 0, () => setView('bank'))}
            {tile('No member', shillings(Math.abs(bal('2800'))), toSort === 0 && bal('2800') !== 0, () => setView('nomember'))}
            {tile('Staff owed', shillings(Math.abs(bal('2400'))), false)}
          </View>
        </View>
      ) : undefined}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
        <Chip label="Statement" count={toSort || undefined} on={view === 'bank'} danger={toSort > 0} onPress={() => setView('bank')} />
        <Chip label="No member" count={noMember || undefined} on={view === 'nomember'} danger={!!noMember} onPress={() => setView('nomember')} />
        <Chip label="Corrections" on={view === 'fix'} onPress={() => setView('fix')} />
        <Chip label="Month end" on={view === 'close'} onPress={() => setView('close')} />
      </ScrollView>
      {view === 'bank' && <BankView accounts={accounts} rec={rec} recError={recError} onChanged={loadAll} />}
      {view === 'nomember' && <NoMemberView accounts={accounts} onChanged={loadAll} />}
      {view === 'fix' && <FixView accounts={accounts} onChanged={loadAll} />}
      {view === 'close' && <CloseView accounts={accounts} />}
    </ScrollScreen>
  );
}

// ---------------------------------------------------------------- pick an account by typing its name or number
function AccountPicker({ accounts, value, onChange, exclude = [], label }: {
  accounts: Account[]; value: string | null; onChange: (code: string) => void; exclude?: string[]; label: string;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const chosen = accounts.find((a) => a.code === value);
  const list = q.trim() === '' ? [] : accounts.filter((a) => !exclude.includes(a.code) && ( `${a.code} ${a.name}`.toLowerCase().includes(q.toLowerCase()))).slice(0, 8);
  if (chosen && !open) {
    return (
      <View style={{ gap: 6 }}>
        <Text style={{ fontSize: 13, color: colors.muted, fontWeight: '600' }}>{label}</Text>
        <Pressable onPress={() => setOpen(true)} accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: colors.yellowSoft }}>
          <Text style={{ fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] }}>{chosen.code}</Text>
          <Text style={{ flex: 1, fontWeight: '700', color: colors.ink, fontSize: 15 }}>{chosen.name}</Text>
          <Text style={{ color: colors.green, fontWeight: '700' }}>Change</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={{ gap: 6 }}>
      <Field label={label} value={q} onChangeText={(v) => { setQ(v); setOpen(true); }} placeholder="Type a name, e.g. bank charges, cash, owner" />
      {list.map((a) => (
        <Pressable key={a.code} onPress={() => { onChange(a.code); setQ(''); setOpen(false); }} accessibilityRole="button"
          style={({ pressed }) => [{ flexDirection: 'row', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line }, pressed && { opacity: 0.7 }]}>
          <Text style={{ width: 40, fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] }}>{a.code}</Text>
          <Text style={{ flex: 1, color: colors.ink }}>{a.name}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------- 1. KCB statement
function BankView({ accounts, rec, recError, onChanged }: { accounts: Account[]; rec: Rec | null; recError: string | null; onChanged: () => void }) {
  const [text, setText] = useState('');
  const [paste, setPaste] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const read = useMemo(() => (text.trim() ? readStatement(text) : null), [text]);

  async function importIt() {
    if (!read?.lines.length) return;
    setBusy(true); setMsg(null); setError(null);
    const { data, error: e } = await supabase.rpc('import_bank_statement', { p_lines: read.lines });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    const r = data as { added: number; already_had: number; skipped: number; matched: number };
    setMsg(`Added ${r.added} line${r.added === 1 ? '' : 's'}${r.already_had ? `, ${r.already_had} already in` : ''}. Matched ${r.matched} to the books automatically.`);
    setText(''); setPaste(false);
    onChanged();
  }

  const diff = rec && rec.statement_balance_minor != null ? rec.statement_balance_minor - rec.book_balance_minor : null;
  const matched = (rec?.counts?.matched ?? 0) + (rec?.counts?.posted ?? 0);
  return (
    <>
      {recError && <ErrorText>{recError}</ErrorText>}
      {rec && (rec.counts || rec.statement_balance_minor != null) && (
        <Card>
          <Text style={{ fontSize: 13, color: colors.muted }}>{`KCB against the books · ${formatDate(rec.from)} to ${formatDate(rec.to)}`}</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 12.5, color: colors.muted }}>{rec.statement_balance_minor != null ? `KCB on ${formatDate(rec.statement_balance_date)}` : 'KCB'}</Text>
              <Text style={{ fontFamily: fonts.figure, fontSize: 20, color: colors.ink }}>{rec.statement_balance_minor != null ? formatKsh(rec.statement_balance_minor) : '–'}</Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 12.5, color: colors.muted }}>The books</Text>
              <Text style={{ fontFamily: fonts.figure, fontSize: 20, color: colors.ink }}>{formatKsh(rec.book_balance_minor)}</Text>
            </View>
          </View>
          {diff != null && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: diff === 0 ? colors.yellowSoft : colors.dangerSoft }}>
              <Ionicons name={diff === 0 ? 'checkmark-circle' : 'alert-circle'} size={22} color={diff === 0 ? colors.good : colors.danger} />
              <Text style={{ flex: 1, fontWeight: '700', color: diff === 0 ? colors.good : colors.danger }}>
                {diff === 0 ? 'KCB and the books agree' : `Off by ${formatKsh(Math.abs(diff))}. Sort the lines below.`}
              </Text>
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Pill label={`${matched} matched`} tone="good" />
            {!!rec.counts?.unmatched && <Pill label={`${rec.counts.unmatched} to sort`} tone="warn" />}
            {!!rec.counts?.ignored && <Pill label={`${rec.counts.ignored} left out`} />}
          </View>
        </Card>
      )}

      {rec && rec.to_sort.length > 0 && <Heading>{`To sort (${rec.to_sort.length})`}</Heading>}
      {rec?.to_sort.map((l) => <SortCard key={l.id} line={l} books={rec.books_only} accounts={accounts} onDone={onChanged} />)}

      {msg && <Body>{msg}</Body>}
      {!paste ? (
        <Pressable accessibilityRole="button" onPress={() => setPaste(true)}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, opacity: pressed ? 0.85 : 1 })}>
          <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: H.gold, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="clipboard-outline" size={20} color={H.bg} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', color: colors.ink, fontSize: 15 }}>Paste the KCB statement</Text>
            <Text style={{ color: colors.muted, fontSize: 13 }}>Copy the whole table, with headings. We match what we can.</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#A9B5AF" />
        </Pressable>
      ) : (
        <Card>
          <Heading>Paste the KCB statement</Heading>
          <Field label="Statement" value={text} onChangeText={setText} multiline numberOfLines={6} placeholder="Transaction Date   Narrative   Money Out   Money In   Balance …" />
          {read?.error && <ErrorText>{read.error}</ErrorText>}
          {read && !read.error && (
            <Body>{`Found ${read.lines.length} line${read.lines.length === 1 ? '' : 's'}: ${formatKsh(read.lines.reduce((s, l) => s + l.in_minor, 0))} in, ${formatKsh(read.lines.reduce((s, l) => s + l.out_minor, 0))} out${read.skipped ? ` (${read.skipped} heading or balance row${read.skipped === 1 ? '' : 's'} left out)` : ''}.`}</Body>
          )}
          {error && <ErrorText>{error}</ErrorText>}
          <Button label={read?.lines.length ? `Add ${read.lines.length} lines and match` : 'Add and match'} onPress={importIt} loading={busy} disabled={!read?.lines.length} />
          <Button label="Close" variant="ghost" onPress={() => { setPaste(false); setText(''); }} />
        </Card>
      )}

      {rec && rec.books_only.length > 0 && (
        <>
          <Heading>{`In the books, not yet at KCB (${rec.books_only.length})`}</Heading>
          <Body muted>Usually money still on its way. If it never reaches KCB, fix it under Corrections.</Body>
          <Card>
            {rec.books_only.slice(0, 30).map((b) => (
              <Row key={b.line_id} label={`${formatDate(b.date)} · ${b.memo}`} value={b.in_minor ? `+${formatKsh(b.in_minor)}` : `−${formatKsh(b.out_minor)}`} />
            ))}
          </Card>
        </>
      )}
    </>
  );
}

function SortCard({ line, books, accounts, onDone }: { line: SortLine; books: BookLine[]; accounts: Account[]; onDone: () => void }) {
  type Act = 'member' | 'account' | 'match' | 'ignore';
  const isIn = line.in_minor > 0;
  const amount = isIn ? line.in_minor : line.out_minor;
  const [act, setAct] = useState<Act | null>(null);
  const [code, setCode] = useState<string | null>(isIn ? null : '5110');
  const [note, setNote] = useState('');
  const [pick, setPick] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const same = books.filter((b) => (isIn ? b.in_minor : b.out_minor) === amount);

  async function save() {
    setBusy(true); setError(null);
    const { error: e } = await supabase.rpc('resolve_statement_line', {
      p_line: line.id, p_action: act === 'member' ? 'member_unknown' : act, p_account_code: act === 'account' ? code : null,
      p_journal_line: act === 'match' ? pick : null, p_note: note || null,
    });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    onDone();
  }

  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
        <Text style={{ flex: 1, color: colors.ink, fontWeight: '700' }}>{line.description}</Text>
        <Text style={{ fontWeight: '800', color: isIn ? colors.green : '#B3261E' }}>{`${isIn ? '+' : '−'}${formatKsh(amount)}`}</Text>
      </View>
      <Body muted>{`${formatDate(line.date)}${line.ref ? ` · ${line.ref}` : ''}`}</Body>
      <Segmented<Act> label="What is it?" value={act} onChange={setAct}
        options={[
          ...(isIn ? [{ value: 'member' as Act, label: 'Member payment' }] : []),
          { value: 'account', label: isIn ? 'Other money in' : 'Cost or payment' },
          ...(same.length ? [{ value: 'match' as Act, label: 'Already booked' }] : []),
          { value: 'ignore', label: 'Leave out' },
        ]} />
      {act === 'member' && <Body muted>It goes to No member yet.</Body>}
      {act === 'account' && (
        <>
          <AccountPicker accounts={accounts} value={code} onChange={setCode} exclude={['1100', '2800']} label={isIn ? 'Where it came from' : 'What it paid for'} />
          <Field label="Note" value={note} onChangeText={setNote} placeholder={isIn ? 'e.g. Owner put in money' : 'e.g. KCB ledger fee'} />
        </>
      )}
      {act === 'match' && same.map((b) => (
        <Pressable key={b.line_id} onPress={() => setPick(b.line_id)} accessibilityRole="button"
          style={{ padding: 10, borderRadius: 10, borderWidth: 1, borderColor: pick === b.line_id ? colors.green : colors.line }}>
          <Text style={{ color: colors.ink }}>{`${formatDate(b.date)} · ${b.memo}`}</Text>
        </Pressable>
      ))}
      {act === 'ignore' && <Field label="Why leave it out?" value={note} onChangeText={setNote} placeholder="e.g. Transfer between our own accounts, both sides already booked" />}
      {error && <ErrorText>{error}</ErrorText>}
      {act && <Button label="Save" onPress={save} loading={busy} disabled={(act === 'match' && !pick) || (act === 'account' && !code)} />}
    </Card>
  );
}

// ---------------------------------------------------------------- 2. Payments that came in with no member
function NoMemberView({ accounts, onChanged }: { accounts: Account[]; onChanged: () => void }) {
  const [items, setItems] = useState<NoMember[] | null>(null);
  const load = useCallback(() => {
    supabase.rpc('unmatched_payments').then(({ data }) => setItems((data as NoMember[]) ?? []));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  if (!items) return null;
  return (
    <>
      <Body muted>Money we cannot match to a member yet. Find the member by phone.</Body>
      {items.length === 0 && <Card><Body>Nothing waiting. Every payment has a member.</Body></Card>}
      {items.map((p) => <PlaceCard key={p.entry_id} item={p} accounts={accounts} onDone={() => { load(); onChanged(); }} />)}
    </>
  );
}

function PlaceCard({ item, accounts, onDone }: { item: NoMember; accounts: Account[]; onDone: () => void }) {
  type Kind = 'member' | 'refund' | 'other';
  type Open = { member: { id: string; name: string | null; member_no: string | null };
    fees: { id: string; kind: string; amount_minor: number; period: string | null }[]; orders: { id: string; ref: string; left_minor: number }[] };
  const [kind, setKind] = useState<Kind | null>(null);
  const [phone, setPhone] = useState('');
  const [open, setOpen] = useState<Open | null>(null);
  const [target, setTarget] = useState<{ kind: 'fee' | 'order'; id: string; max: number } | null>(null);
  const [amount, setAmount] = useState('');
  const [ref, setRef] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function findMember() {
    setError(null); setOpen(null); setTarget(null);
    const { data, error: e } = await supabase.rpc('member_open_items', { p_phone: phone });
    if (e) return setError(friendlyError(e));
    setOpen(data as Open);
  }
  function choose(k: 'fee' | 'order', id: string, max: number) {
    setTarget({ kind: k, id, max });
    setAmount(String(Math.min(max, item.left_minor) / 100));
  }
  async function save() {
    setBusy(true); setError(null);
    const { error: e } = await supabase.rpc('allocate_unmatched', {
      p_entry: item.entry_id,
      p_kind: kind === 'member' ? target?.kind : kind,
      p_target: kind === 'member' ? target?.id : null,
      p_amount_minor: shillingsToMinor(amount || String(item.left_minor / 100)),
      p_reference: ref || null, p_account_code: kind === 'other' ? code : null, p_note: note || null,
    });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    onDone();
  }

  const FEE: Record<string, string> = { registration: 'Registration', maintenance: 'Monthly fee', upfront: 'Upfront payment', passbook: 'Passbook' };
  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
        <Text style={{ flex: 1, color: colors.ink, fontWeight: '700' }}>{item.memo}</Text>
        <Text style={{ fontWeight: '800', color: colors.green }}>{formatKsh(item.left_minor)}</Text>
      </View>
      <Body muted>{`${formatDate(item.date)} · in ${item.account === '1250' ? 'the old GAB account' : item.account === '1300' ? 'cash' : 'KCB'}${item.left_minor < item.amount_minor ? ` · ${formatKsh(item.amount_minor - item.left_minor)} already placed` : ''}`}</Body>
      <Segmented<Kind> label="Whose is it?" value={kind} onChange={setKind}
        options={[{ value: 'member', label: 'A member' }, { value: 'refund', label: 'Sent back' }, { value: 'other', label: 'Not a member' }]} />
      {kind === 'member' && (
        <>
          <Field label="Member's phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0712 345 678" />
          <Button label="Find" variant="ghost" icon="search" onPress={findMember} disabled={phone.replace(/\D/g, '').length < 9} />
          {open && (
            <>
              <Body>{`${open.member.name ?? 'Member'}${open.member.member_no ? ` · ${open.member.member_no}` : ''}`}</Body>
              {open.fees.length === 0 && open.orders.length === 0 && <Body muted>Nothing owed by this member.</Body>}
              {open.fees.map((f) => (
                <Pressable key={f.id} onPress={() => choose('fee', f.id, f.amount_minor)} accessibilityRole="button"
                  style={{ padding: 10, borderRadius: 10, borderWidth: 1, borderColor: target?.id === f.id ? colors.green : colors.line }}>
                  <Text style={{ color: colors.ink }}>{`${FEE[f.kind] ?? f.kind}${f.period ? ` ${formatDate(f.period)}` : ''} · ${formatKsh(f.amount_minor)}`}</Text>
                </Pressable>
              ))}
              {open.orders.map((o) => (
                <Pressable key={o.id} onPress={() => choose('order', o.id, o.left_minor)} accessibilityRole="button"
                  style={{ padding: 10, borderRadius: 10, borderWidth: 1, borderColor: target?.id === o.id ? colors.green : colors.line }}>
                  <Text style={{ color: colors.ink }}>{`Order ${o.ref} · ${formatKsh(o.left_minor)} left`}</Text>
                </Pressable>
              ))}
              {target && <Field label="Amount (KSh)" value={amount} onChangeText={setAmount} keyboardType="numeric" />}
              {target && <Field label="M-Pesa code (if known)" value={ref} onChangeText={setRef} autoCapitalize="characters" />}
            </>
          )}
        </>
      )}
      {kind === 'refund' && (
        <>
          <Field label="Amount sent back (KSh)" value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder={String(item.left_minor / 100)} />
          <Field label="Refund reference" value={ref} onChangeText={setRef} autoCapitalize="characters" />
        </>
      )}
      {kind === 'other' && (
        <>
          <AccountPicker accounts={accounts} value={code} onChange={setCode} exclude={['2800']} label="What it really was" />
          <Field label="Note" value={note} onChangeText={setNote} placeholder="e.g. Owner topping up the account" />
        </>
      )}
      {error && <ErrorText>{error}</ErrorText>}
      {kind && <Button label="Save" onPress={save} loading={busy}
        disabled={(kind === 'member' && !target) || (kind === 'refund' && ref.length < 6) || (kind === 'other' && (!code || note.length < 5))} />}
    </Card>
  );
}

// ---------------------------------------------------------------- 3. Corrections by hand
type Line = { code: string | null; side: 'in' | 'out'; amount: string };
function FixView({ accounts, onChanged }: { accounts: Account[]; onChanged: () => void }) {
  const [memo, setMemo] = useState('');
  const [lines, setLines] = useState<Line[]>([{ code: null, side: 'in', amount: '' }, { code: null, side: 'out', amount: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [recent, setRecent] = useState<Correction[]>([]);
  const [reason, setReason] = useState<Record<string, string>>({});
  const load = useCallback(() => {
    supabase.rpc('recent_corrections').then(({ data }) => setRecent((data as Correction[]) ?? []));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const dr = lines.reduce((s, l) => s + (l.side === 'in' ? shillingsToMinor(l.amount) : 0), 0);
  const cr = lines.reduce((s, l) => s + (l.side === 'out' ? shillingsToMinor(l.amount) : 0), 0);
  const ready = memo.trim().length >= 10 && dr > 0 && dr === cr && lines.every((l) => l.code && shillingsToMinor(l.amount) > 0);
  const set = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));

  async function post() {
    setBusy(true); setError(null); setMsg(null);
    const { error: e } = await supabase.rpc('book_correction', {
      p_memo: memo,
      p_lines: lines.map((l) => ({ account_code: l.code, [l.side === 'in' ? 'debit_minor' : 'credit_minor']: shillingsToMinor(l.amount) })),
    });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setMsg('Correction saved.');
    setMemo(''); setLines([{ code: null, side: 'in', amount: '' }, { code: null, side: 'out', amount: '' }]);
    load(); onChanged();
  }
  async function reverse(c: Correction) {
    setError(null);
    const { error: e } = await supabase.rpc('reverse_correction', { p_entry: c.id, p_reason: reason[c.id] ?? '' });
    if (e) return setError(friendlyError(e));
    load(); onChanged();
  }

  return (
    <>
      <Card>
        <Heading>Correct the books</Heading>
        <Body muted>For mistakes and moves between accounts. Both sides must be equal.</Body>
        <Field label="What happened and why" value={memo} onChangeText={setMemo} placeholder="e.g. KSh 3,000 paid into GAB was really sent to KCB" />
        {lines.map((l, i) => (
          <View key={i} style={{ gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.line }}>
            <AccountPicker accounts={accounts} value={l.code} onChange={(c) => set(i, { code: c })} label={`Account ${i + 1}`} />
            <Segmented<'in' | 'out'> label="" value={l.side} onChange={(s) => set(i, { side: s })}
              options={[{ value: 'in', label: 'Goes up (debit)' }, { value: 'out', label: 'Goes down (credit)' }]} />
            <Field label="Amount (KSh)" value={l.amount} onChangeText={(v) => set(i, { amount: v })} keyboardType="numeric" />
            {lines.length > 2 && <Button label="Remove this line" variant="ghost" onPress={() => setLines((ls) => ls.filter((_, j) => j !== i))} />}
          </View>
        ))}
        {lines.length < 12 && <Button label="Add a line" variant="ghost" icon="add" onPress={() => setLines((ls) => [...ls, { code: null, side: 'out', amount: '' }])} />}
        <Row label="Goes up" value={formatKsh(dr)} />
        <Row label="Goes down" value={formatKsh(cr)} />
        {dr !== cr && <Pill label={`Not equal: ${formatKsh(Math.abs(dr - cr))} apart`} tone="warn" />}
        {error && <ErrorText>{error}</ErrorText>}
        {msg && <Body>{msg}</Body>}
        <Button label="Save correction" onPress={post} loading={busy} disabled={!ready} />
      </Card>

      {recent.length > 0 && <Heading>Recent corrections</Heading>}
      {recent.map((c) => (
        <Card key={c.id}>
          <Text style={{ fontWeight: '700', color: colors.ink }}>{c.memo}</Text>
          <Body muted>{`${formatDate(c.posted_at)}${c.by ? ` · ${c.by}` : ''}${c.kind === 'manual_reversal' ? ' · reversal' : ''}`}</Body>
          {c.lines.map((l, i) => (
            <Row key={i} label={`${l.code} · ${l.name}`} value={l.debit_minor ? `+${formatKsh(l.debit_minor)}` : `−${formatKsh(l.credit_minor)}`} />
          ))}
          {c.reversed && <Pill label="Reversed" tone="neutral" />}
          {c.kind === 'manual' && !c.reversed && (
            <>
              <Field label="Reason to undo it" value={reason[c.id] ?? ''} onChangeText={(v) => setReason((r) => ({ ...r, [c.id]: v }))} />
              <Button label="Undo this correction" variant="ghost" onPress={() => reverse(c)} disabled={(reason[c.id] ?? '').trim().length < 5} />
            </>
          )}
        </Card>
      ))}
    </>
  );
}

// ---------------------------------------------------------------- 4. Month end
function CloseView({ accounts }: { accounts: Account[] }) {
  const { profile } = useAuth();
  const months = useMemo(() => {
    const d = new Date(); const out: string[] = [];
    for (let i = 1; i <= 3; i++) { const m = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-01`); }
    return out;
  }, []);
  const [month, setMonth] = useState(months[0]);
  const [check, setCheck] = useState<MonthCheck | null>(null);
  const [owner, setOwner] = useState(false);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    supabase.rpc('month_end_check', { p_month: month }).then(({ data, error: e }) => (e ? setError(friendlyError(e)) : setCheck(data as MonthCheck)));
  }, [month]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { supabase.rpc('is_owner').then(({ data }) => setOwner(!!data)); }, [profile?.id]);

  async function close() {
    setBusy(true); setError(null);
    const { error: e } = await supabase.rpc('close_month', { p_month: month, p_override_reason: check?.can_close ? null : why });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    load();
  }
  const label = (iso: string) => new Date(iso + 'T00:00').toLocaleDateString('en-KE', { month: 'long', year: 'numeric' });
  const profit = check ? check.profit.income_minor - check.profit.costs_minor : 0;

  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
        {months.map((m) => <Chip key={m} label={label(m)} on={m === month} onPress={() => setMonth(m)} />)}
      </ScrollView>
      {check && (
        <Card>
          <Heading>{label(check.month)}</Heading>
          {check.closed && <Pill label="Closed" tone="good" />}
          {check.checks.map((c) => (
            <View key={c.key} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 6 }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.ok ? H.gold : c.hard ? colors.dangerSoft : colors.yellowSoft }}>
                <Ionicons name={c.ok ? 'checkmark' : c.hard ? 'close' : 'alert'} size={16} color={c.ok ? H.bg : c.hard ? colors.danger : colors.warnText} />
              </View>
              <Text style={{ flex: 1, color: colors.ink, fontSize: 14.5 }}>{c.label}</Text>
            </View>
          ))}
          <Row label="Income" value={formatKsh(check.profit.income_minor)} />
          <Row label="Costs" value={formatKsh(check.profit.costs_minor)} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, borderRadius: 16, backgroundColor: profit >= 0 ? H.gold : colors.dangerSoft }}>
            <Text style={{ fontWeight: '800', color: profit >= 0 ? H.bg : colors.danger }}>{profit >= 0 ? 'Profit' : 'Loss'}</Text>
            <Text style={{ fontFamily: fonts.figure, fontSize: 20, color: profit >= 0 ? H.bg : colors.danger }}>{formatKsh(Math.abs(profit))}</Text>
          </View>
          {!check.closed && !check.month_over && <Body muted>The month is not over yet.</Body>}
          {!check.closed && check.month_over && !check.can_close && !owner && <Body muted>Sort the red items, then close. Amber items are reminders.</Body>}
          {!check.closed && check.month_over && !check.can_close && owner && (
            <Field label="Close anyway: reason (owner only)" value={why} onChangeText={setWhy} placeholder="e.g. KCB statement not yet issued; closing on our records" />
          )}
          {error && <ErrorText>{error}</ErrorText>}
          {!check.closed && check.month_over && (
            <Button label="Close the month" onPress={close} loading={busy} disabled={!check.can_close && !(owner && why.trim().length >= 10)} />
          )}
        </Card>
      )}

      <Heading>Balances today</Heading>
      {([['asset', 'What we have'], ['liability', 'What we owe'], ['equity', 'Owners'], ['income', 'Earned'], ['expense', 'Spent']] as const).map(([type, title]) => {
        const list = accounts.filter((a) => a.type === type && a.balance_minor !== 0);
        if (!list.length) return null;
        const sign = type === 'asset' || type === 'expense' ? 1 : -1;
        const total = list.reduce((t, a) => t + sign * a.balance_minor, 0);
        return (
          <Card key={type}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <Text style={{ fontFamily: fonts.displayMedium, fontSize: 16, color: colors.ink }}>{title}</Text>
              <Text style={{ fontFamily: fonts.figure, fontSize: 16, color: colors.ink }}>{formatKsh(total)}</Text>
            </View>
            {list.map((a) => (
              <View key={a.code} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.line }}>
                <Text style={{ width: 40, fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] }}>{a.code}</Text>
                <Text style={{ flex: 1, color: colors.ink, fontSize: 14 }} numberOfLines={1}>{a.name}</Text>
                <Text style={{ color: colors.ink, fontWeight: '700', fontSize: 14, fontVariant: ['tabular-nums'] }}>{formatKsh(sign * a.balance_minor)}</Text>
              </View>
            ))}
          </Card>
        );
      })}
    </>
  );
}
