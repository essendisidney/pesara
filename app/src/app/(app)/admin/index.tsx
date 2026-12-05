import { Ionicons } from '@expo/vector-icons';
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';

import { QuickAction } from '@/components/lux';
import { AdminHero, AdminTabs, EnquiriesPanel, FacilitationPanel, OfficersPanel, OverviewPanel, TeamPanel, DownloadReport } from '@/components/admin-panels';
import { AdminDesk } from '@/components/admin-desk';
import { ComplaintsPanel } from '@/components/complaints';
import { InvestorsAdmin } from '@/components/investors-admin';
import { NewClients } from '@/components/new-clients';
import { OpsCollections } from '@/components/ops-collections';
import { OwnerNumbers, OwnerRisks, OwnerToday, riskCount, useOwnerBoard } from '@/components/owner-board';
import { FinanceHome, FinanceInsights } from '@/components/finance-home';
import { PerformancePanel } from '@/components/performance-panel';
import { AppProblems } from '@/components/app-problems';
import { Body, Button, Card, ErrorText, Field, Heading, Pill, Row, ScrollScreen, Segmented } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { formatDate, formatKsh } from '@/lib/money';
import { parseReceipts } from '@/lib/sms-receipts';
import { formatKenyanPhone, normalizeKenyanPhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { STATUS_LABEL, type StockRequest, type StockStatus } from '@/lib/types';
import { colors, fonts } from '@/theme';
import { ScorecardPanel } from '@/components/scorecard';
import { SecurityPanel } from '@/components/security-panel';
import { StaffPanel } from '@/components/staff-panel';

type Member = { id: string; phone: string; full_name: string | null; submitted_at: string | null };
// Finance: Money in, Money out, Books, More. Operations: Collections, Officers, Complaints, Results.
type Tab = 'in' | 'out' | 'books' | 'more' | 'collections' | 'officers' | 'complaints' | 'results' | 'members' | 'today' | 'money' | 'people' | 'risks';
type MoneySub = 'in' | 'out';
type PeopleSub = 'staff' | 'officers' | 'members' | 'team';
type More = 'today' | 'performance' | 'investors' | 'staff' | 'members' | 'officers' | 'team' | 'complaints' | 'enquiries' | 'security' | 'settings';
// Old links (/admin?tab=payments and so on) still land in the right place.
function place(t: string | undefined, finance: boolean): { tab: Tab; more?: More } {
  if (finance) {
    if (!t || t === 'overview' || t === 'payments' || t === 'in') return { tab: 'in' };
    if (t === 'stock' || t === 'out') return { tab: 'out' };
    const m: Record<string, More> = { members: 'members', staff: 'staff', complaints: 'complaints', investors: 'investors', performance: 'performance', officers: 'officers', enquiries: 'enquiries', security: 'security', team: 'team' };
    return { tab: 'more', more: m[t] ?? 'today' };
  }
  const o: Record<string, Tab> = { members: 'members', officers: 'officers', complaints: 'complaints', enquiries: 'complaints', performance: 'results', results: 'results' };
  return { tab: (t && o[t]) || 'collections' };
}
type Claim = {
  id: string; first_approved_by: string | null; member_id: string; fee_id: string | null; request_id: string | null; amount_minor: number; mpesa_ref: string; submitted_at: string;
  profiles: { full_name: string | null; phone: string } | null;
  member_fees: { kind: string } | null;
  stock_requests: { ref: string } | null;
};

const STOCK_QUEUE: StockStatus[] = ['requested', 'offered', 'accepted', 'supplier_paid', 'delivered'];

// Sends any queued SMS receipts. Fire and forget: the queue retries on the next call.
const flushSms = () => { supabase.functions.invoke('sms-outbox').catch(() => undefined); };

// Only admins and operations open this screen; anyone else (for example from the home-screen shortcut) goes home.
export default function Admin() {
  const { profile } = useAuth();
  if (profile && profile.role !== 'admin' && profile.role !== 'operations') return <Redirect href="/" />;
  return <AdminScreen />;
}

function AdminScreen() {
  const { profile, session } = useAuth();
  const me = session?.user.id;
  const [dualMin, setDualMin] = useState(1000000);
  const [owner, setOwner] = useState(false);
  const [moneySub, setMoneySub] = useState<MoneySub>('in');
  const [peopleSub, setPeopleSub] = useState<PeopleSub>('staff');
  const board = useOwnerBoard(owner);
  const [late, setLate] = useState(0);
  type Withdrawal = { id: string; amount_minor: number; requested_at: string; profiles: { full_name: string | null; phone: string } | null };
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [payoutRef, setPayoutRef] = useState<Record<string, string>>({});
  const loadWithdrawals = useCallback(() => {
    supabase.from('savings_withdrawals').select('id, amount_minor, requested_at, profiles!savings_withdrawals_member_id_fkey(full_name, phone)')
      .eq('status', 'requested').order('requested_at').then(({ data }) => setWithdrawals((data as unknown as Withdrawal[]) ?? []));
  }, []);
  async function decideWithdrawal(w: Withdrawal, pay: boolean) {
    setClaimError(null);
    setClaimBusy(w.id + pay);
    const { error } = await supabase.rpc('decide_savings_withdrawal', { p_id: w.id, p_pay: pay, p_ref: payoutRef[w.id] ?? '', p_note: rejectNote[w.id] ?? null });
    setClaimBusy(null);
    if (error) return setClaimError(error.message);
    if (pay) flushSms();
    loadWithdrawals();
  }
  // Segregation of duties: only finance admins confirm money; operations oversees people.
  const finance = profile?.role === 'admin';
  const { tab: startTab } = useLocalSearchParams<{ tab?: string }>();
  const first = place(startTab, finance);
  const [tab, setTab] = useState<Tab>(first.tab);
  const [more, setMore] = useState<More>(first.more ?? 'today');
  // Opening a job from Home lands on the right tab, even if this screen was already open.
  useEffect(() => { if (startTab) { const p = place(startTab, finance); setTab(p.tab); if (p.more) setMore(p.more); } }, [startTab, finance]);
  const { width } = useWindowDimensions();
  const wide = width >= 1024;
  const [members, setMembers] = useState<Member[]>([]);
  const [orders, setOrders] = useState<(StockRequest & { express?: boolean; profiles: { full_name: string | null } | null; member_fees?: { kind: string; status: string }[] })[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [rejectNote, setRejectNote] = useState<Record<string, string>>({});
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [showOthers, setShowOthers] = useState(false);
  const [claimBusy, setClaimBusy] = useState<string | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);
  type Remit = { id: string; mpesa_ref: string; amount_minor: number; submitted_at: string; officer_phone: string | null; entered_by: string | null; first_approved_by: string | null;
    officer: { full_name: string | null; phone: string } | null;
    remittance_lines: { item: string; amount_minor: number; member_name: string | null; member_phone: string | null; profiles: { full_name: string | null; phone: string } | null; stock_requests: { ref: string } | null }[];
    remittance_payments: { mpesa_ref: string; amount_minor: number; paid_to: string }[] };
  const [remits, setRemits] = useState<Remit[]>([]);
  const [paybill, setPaybill] = useState('');
  const [accountNo, setAccountNo] = useState('');
  const [payMsg, setPayMsg] = useState<string | null>(null);
  const [smsText, setSmsText] = useState('');
  const [smsMsg, setSmsMsg] = useState<string | null>(null);
  const [smsBusy, setSmsBusy] = useState(false);
  const [smsOpen, setSmsOpen] = useState(false);
  const parsed = parseReceipts(smsText);

  async function saveReceipts() {
    setSmsMsg(null);
    if (parsed.length === 0) return setSmsMsg('No M-Pesa codes found. Paste the full SMS text.');
    setSmsBusy(true);
    const { data, error } = await supabase.rpc('admin_add_receipts', { p_receipts: parsed });
    setSmsBusy(false);
    if (error) return setSmsMsg(error.message);
    const r = data as { added: number; already_had: number; collections_confirmed: number; payments_confirmed: number; need_second_admin: number };
    setSmsMsg(`Saved ${r.added} new receipt${r.added === 1 ? '' : 's'}${r.already_had ? ` (${r.already_had} already saved)` : ''}. `
      + `Confirmed ${r.collections_confirmed} collection${r.collections_confirmed === 1 ? '' : 's'} and ${r.payments_confirmed} member payment${r.payments_confirmed === 1 ? '' : 's'}.`
      + (r.need_second_admin ? ` ${r.need_second_admin} large one${r.need_second_admin === 1 ? '' : 's'} now need${r.need_second_admin === 1 ? 's' : ''} a second admin.` : '')
      + (r.collections_confirmed + r.payments_confirmed + r.need_second_admin === 0 ? ' Anything still listed below needs more SMS or a manual check.' : ''));
    setSmsText('');
    flushSms();
    loadClaims();
    loadRemits();
  }

  const loadRemits = useCallback(() => {
    supabase.from('remittances')
      .select('id, mpesa_ref, amount_minor, submitted_at, officer_phone, entered_by, first_approved_by, officer:profiles!remittances_officer_id_fkey(full_name, phone), remittance_lines(item, amount_minor, member_name, member_phone, profiles(full_name, phone), stock_requests(ref)), remittance_payments(mpesa_ref, amount_minor, paid_to)')
      .eq('status', 'pending').order('submitted_at')
      .then(({ data }) => setRemits((data as never) ?? []));
  }, []);

  async function reviewRemit(r: Remit, accept: boolean) {
    setClaimError(null);
    setClaimBusy(r.id + accept);
    const { error } = await supabase.rpc('review_remittance', { p_remittance: r.id, p_accept: accept, p_note: rejectNote[r.id] ?? null });
    setClaimBusy(null);
    if (error) return setClaimError(error.message);
    if (accept) flushSms();
    loadRemits();
  }

  const loadClaims = useCallback(() => {
    supabase.from('payment_claims')
      .select('*, profiles!payment_claims_member_id_fkey(full_name, phone), member_fees(kind), stock_requests(ref)')
      .eq('status', 'pending').order('submitted_at')
      .then(({ data }) => setClaims((data as Claim[]) ?? []));
  }, []);

  async function reviewClaim(c: Claim, accept: boolean) {
    setClaimError(null);
    setClaimBusy(c.id + accept);
    const { error } = await supabase.rpc('review_payment_claim', { p_claim: c.id, p_accept: accept, p_note: rejectNote[c.id] ?? null });
    setClaimBusy(null);
    if (error) return setClaimError(error.message);
    if (accept) flushSms();
    loadClaims();
  }

  // Batch confirm: tick every payment found on the KCB statement, then confirm them together.
  // Each one still goes through the same check as its own button, so the two-admin rule still holds.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [batchMsg, setBatchMsg] = useState<string | null>(null);
  const canRemit = (r: Remit) => finance && (owner || (r.entered_by !== me && r.first_approved_by !== me));
  const canClaim = (c: Claim) => finance && (owner || c.first_approved_by !== me);
  const pickable = [...remits.filter(canRemit).map((r) => 'r:' + r.id), ...claims.filter(canClaim).map((c) => 'c:' + c.id)];
  const pickedTotal = remits.filter((r) => picked.has('r:' + r.id)).reduce((a, r) => a + r.amount_minor, 0)
    + claims.filter((c) => picked.has('c:' + c.id)).reduce((a, c) => a + c.amount_minor, 0);
  const toggle = (k: string) => setPicked((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  async function confirmPicked() {
    setBatchMsg(null); setClaimError(null); setClaimBusy('batch');
    let ok = 0; const failed: string[] = [];
    for (const r of remits.filter((x) => picked.has('r:' + x.id))) {
      const { error } = await supabase.rpc('review_remittance', { p_remittance: r.id, p_accept: true, p_note: null });
      if (error) failed.push(`${r.mpesa_ref}: ${error.message}`); else ok += 1;
    }
    for (const c of claims.filter((x) => picked.has('c:' + x.id))) {
      const { error } = await supabase.rpc('review_payment_claim', { p_claim: c.id, p_accept: true, p_note: null });
      if (error) failed.push(`${c.mpesa_ref}: ${error.message}`); else ok += 1;
    }
    setClaimBusy(null); setPicked(new Set());
    if (ok) flushSms();
    setBatchMsg(`${ok} confirmed.${failed.length ? ` ${failed.length} not confirmed: ${failed.join('; ')}` : ''}`);
    loadRemits(); loadClaims();
  }
  const Tick = ({ k }: { k: string }) => (
    <Pressable onPress={() => toggle(k)} accessibilityRole="checkbox" accessibilityState={{ checked: picked.has(k) }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 }}>
      <Ionicons name={picked.has(k) ? 'checkbox' : 'square-outline'} size={22} color={picked.has(k) ? colors.green : colors.muted} />
      <Text style={{ color: colors.muted, fontSize: 13 }}>{picked.has(k) ? 'Ticked to confirm with the others' : 'Tick to confirm with others'}</Text>
    </Pressable>
  );

  async function savePaymentDetails() {
    setPayMsg(null);
    const { error } = await supabase.rpc('set_payment_settings', { p_paybill: paybill.trim(), p_account_no: accountNo.replace(/\s/g, '') });
    setPayMsg(error ? error.message : 'Saved. Members now see these details when they pay.');
  }
  const [find, setFind] = useState('');
  const [findError, setFindError] = useState<string | null>(null);

  const [officer, setOfficer] = useState('');
  const [officerMsg, setOfficerMsg] = useState<string | null>(null);
  const [officerError, setOfficerError] = useState<string | null>(null);

  async function addOfficer() {
    setOfficerError(null);
    setOfficerMsg(null);
    const p = normalizeKenyanPhone(officer);
    if (!p) return setOfficerError('Enter a Kenyan mobile number.');
    const { data, error } = await supabase.rpc('add_field_officer', { p_phone: p });
    if (error) return setOfficerError(error.message);
    setOfficer('');
    setOfficerMsg(data === 'switched_on'
      ? `${formatKenyanPhone(p)} is now a field officer. They see Register a member next time they open the app.`
      : `${formatKenyanPhone(p)} is approved. Their account opens as a field officer the first time they sign in.`);
  }

  async function findMember() {
    setFindError(null);
    const p = normalizeKenyanPhone(find);
    if (!p) return setFindError('Enter a Kenyan mobile number.');
    const { data } = await supabase.from('profiles').select('id').eq('phone', p).maybeSingle();
    if (!data) return setFindError('Nobody has signed up with that number yet. Ask them to open the app and sign in once.');
    router.push({ pathname: '/admin/member/[id]', params: { id: (data as { id: string }).id } });
  }

  const loadAll = useCallback(() => Promise.all([
    supabase.from('profiles').select('id, phone, full_name, submitted_at').eq('status', 'under_review')
      .order('submitted_at').then(({ data }) => setMembers((data as Member[]) ?? [])),
    supabase.from('stock_requests').select('*, profiles!stock_requests_member_id_fkey(full_name), member_fees(kind, status)').in('status', STOCK_QUEUE)
      .order('created_at').then(({ data }) => setOrders((data as never) ?? [])),
    supabase.from('payment_settings').select('paybill, account_no').single().then(({ data }) => {
      const ps = data as { paybill: string; account_no: string | null } | null;
      if (ps) { setPaybill(ps.paybill); setAccountNo(ps.account_no ?? ''); }
    }),
    supabase.from('approval_settings').select('dual_approval_minor').maybeSingle().then(({ data }) => {
      const a = data as { dual_approval_minor: number } | null;
      if (a) setDualMin(a.dual_approval_minor);
    }),
    supabase.rpc('is_owner').then(({ data }) => setOwner(data === true)),
    supabase.rpc('repayment_watchlist').then(({ data }) => setLate(((data as { overdue_minor: number }[] | null) ?? []).filter((x) => Number(x.overdue_minor) > 0).length)),
    loadClaims(),
    loadRemits(),
    loadWithdrawals(),
  ]), [loadClaims, loadRemits, loadWithdrawals]);
  useFocusEffect(useCallback(() => { loadAll(); }, [loadAll]));

  // New-client orders already show in their own cards above, so Other open orders leaves them out (same rule as new_client_queue).
  const inQueue = (o: (typeof orders)[number]) => !!o.express && (o.status === 'requested' || o.status === 'accepted')
    && ((o as { eligibility?: { source?: string } }).eligibility?.source === 'new_client' || Date.parse(o.created_at) > Date.now() - 14 * 86400000);
  const v: string = owner && (tab === 'today' || tab === 'risks') ? `owner-${tab}` : owner && tab === 'money' ? moneySub : owner && tab === 'people' ? peopleSub : finance && tab === 'more' ? more : tab;
  const adminTabs: { value: Tab; label: string; count?: number }[] = owner ? [
    { value: 'today', label: 'Today' },
    { value: 'money', label: 'Money', count: claims.length + remits.length + orders.filter((o) => o.status === 'requested').length },
    { value: 'people', label: 'People' },
    { value: 'risks', label: 'Risks', count: riskCount(board.b) },
  ] : finance ? [
    { value: 'in', label: 'Money in', count: claims.length + remits.length + orders.filter((o) => o.status === 'requested').length },
    { value: 'out', label: 'Money out', count: orders.filter((o) => o.status === 'accepted').length + withdrawals.length },
    { value: 'books', label: 'Books' },
    { value: 'more', label: 'More' },
  ] : [
    { value: 'collections', label: 'Collections', count: late },
    { value: 'officers', label: 'Officers' },
    { value: 'complaints', label: 'Complaints' },
    { value: 'results', label: 'Results' },
  ];
  // The number on the green top: what waits on this person.
  const waitingIn = claims.length + remits.length + orders.filter((o) => o.status === 'requested').length;
  const waitingOut = orders.filter((o) => o.status === 'accepted').length + withdrawals.length;
  const ownerWaiting = board.b ? Number(board.b.second) + Number(board.b.new_clients) + Number(board.b.signins) : 0;
  const topCount = owner ? ownerWaiting : finance ? waitingIn + waitingOut : late;
  const topLabel = owner ? (ownerWaiting === 1 ? 'thing waiting on you' : 'things waiting on you')
    : finance ? `to do · ${waitingIn} money in, ${waitingOut} money out` : (late === 1 ? 'client late today' : 'clients late today');
  // Books is its own screen; the tab just opens it.
  // The owner sees Today, Money, People, Risks. Anything else still opens under More.
  const goOwner = (t: string) => {
    if (t === 'today' || t === 'risks') return setTab(t);
    if (t === 'in' || t === 'payments' || t === 'out' || t === 'stock') { setTab('money'); return setMoneySub(t === 'out' || t === 'stock' ? 'out' : 'in'); }
    if (t === 'staff' || t === 'officers' || t === 'members' || t === 'team') { setTab('people'); return setPeopleSub(t); }
    if (t === 'overview') return setTab('today');
    const p = place(t, true); setTab(p.tab); if (p.more) setMore(p.more);
  };
  const go = (t: string) => { if (owner) return goOwner(t); const p = place(t, finance); setTab(p.tab); if (p.more) setMore(p.more); };
  useEffect(() => { if (owner) goOwner(startTab ?? 'today'); }, [owner]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (t: Tab) => (t === 'books' ? router.push('/admin/books') : setTab(t));
  // One order row, the same in Money in and Money out.
  const upReady = (o: (typeof orders)[number]) => { const up = o.member_fees?.find((f) => f.kind === 'upfront'); return !up || up.status === 'paid' || up.status === 'waived'; };
  const orderCard = (o: (typeof orders)[number]) => {
    const name = o.profiles?.full_name ?? 'Member';
    const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
    const product = ({ duka_stock: 'Duka Stock', asset: 'Asset Finance', boda: 'Boda Finance', school_fees: 'School Fees', qard: 'Qard Hassan' } as Record<string, string>)[o.product_code] ?? o.product_code;
    return (
      <Pressable key={o.id} onPress={() => router.push({ pathname: '/admin/stock/[id]', params: { id: o.id } })}>
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.greenSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.display, color: colors.green, fontSize: 15 }}>{initials}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 15 }} numberOfLines={1}>{name}</Text>
              <Text style={{ color: colors.muted, fontSize: 13 }} numberOfLines={1}>{[o.ref, product, o.supplier_name].filter(Boolean).join(' · ')}</Text>
            </View>
            <Text style={{ fontFamily: fonts.figure, fontSize: 16, color: colors.ink }}>{formatKsh(o.sale_price_minor ?? o.requested_total_minor)}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {o.status === 'requested' && <Pill label="Make the offer" tone="warn" />}
            {o.express && <Pill label="Express" tone="good" />}
            {o.status === 'accepted' && <Pill label={upReady(o) ? (o.express ? 'Upfront confirmed: pay the wholesaler today' : 'Pay the supplier') : 'Waiting for the upfront payment'} tone={upReady(o) ? 'warn' : 'neutral'} />}
          </View>
        </Card>
      </Pressable>
    );
  };
  const sortX = (l: typeof orders) => [...l].sort((a, b) => Number(!!b.express) - Number(!!a.express));
  const needOffer = sortX(orders.filter((o) => o.status === 'requested' && !inQueue(o)));
  const toPay = sortX(orders.filter((o) => o.status === 'accepted' && !inQueue(o) && upReady(o)));
  const waitUp = sortX(orders.filter((o) => o.status === 'accepted' && !inQueue(o) && !upReady(o)));
  const others = orders.filter((o) => !['requested', 'accepted'].includes(o.status) && !inQueue(o));

  const body = (
    <>
      {!wide && <AdminTabs<Tab>
        value={tab}
        onChange={pick}
        tabs={adminTabs}
      />}
      {owner && tab === 'today' && <OwnerToday b={board.b} err={board.err} go={go} numbers={wide} />}
      {owner && tab === 'today' && <QuickAction label="The books: KCB statement, corrections, month end" icon="book-outline" onPress={() => router.push('/admin/books')} />}
      {owner && tab === 'today' && <QuickAction label="More tools: investors, performance, security" icon="apps-outline" onPress={() => { setTab('more'); setMore('performance'); }} />}
      {owner && tab === 'risks' && <OwnerRisks b={board.b} err={board.err} go={go} />}
      {owner && tab === 'money' && <Segmented<MoneySub> label="" value={moneySub} onChange={setMoneySub} options={[{ value: 'in', label: 'Money in' }, { value: 'out', label: 'Money out' }]} />}
      {owner && tab === 'people' && <Segmented<PeopleSub> label="" value={peopleSub} onChange={setPeopleSub}
        options={[{ value: 'staff', label: 'Staff and pay' }, { value: 'officers', label: 'Officers' }, { value: 'members', label: `Members${members.length ? ` (${members.length})` : ''}` }, { value: 'team', label: 'Team' }]} />}
      {(v === 'in' || v === 'collections') && <QuickAction label="New client and order" icon="person-add-outline" onPress={() => router.push('/officer/new-client')} />}
      {v === 'today' && <QuickAction label="The books: KCB statement, corrections, month end" icon="book-outline" onPress={() => router.push('/admin/books')} />}
      {v === 'today' && (
        <FinanceHome onOpen={go}
          counts={{ orders: orders.filter((o) => o.status === 'requested' && !(o as { eligibility?: { source?: string } }).eligibility?.source).length,
            members: members.length, claims: claims.length, remits: remits.length, withdrawals: withdrawals.length }} />
      )}
      {v === 'results' && <ScorecardPanel />}
      {(v === 'results' || v === 'today') && <AppProblems />}
      {(v === 'results' || v === 'performance') && <DownloadReport />}
      {!finance && v === 'officers' && <NewClients finance={false} />}
      {(v === 'results' || v === 'team') && <TeamPanel />}
      {(v === 'results' || v === 'team') && <OverviewPanel finance={finance} />}
      {finance && tab === 'more' && (
        <Segmented<More> label="" value={more} onChange={setMore}
          options={[{ value: 'today', label: 'Today' }, { value: 'performance', label: 'Performance' }, { value: 'investors', label: 'Investors' }, { value: 'staff', label: 'Staff and pay' },
            { value: 'members', label: `Members${members.length ? ` (${members.length})` : ''}` }, { value: 'officers', label: 'Officers' }, { value: 'team', label: 'Team' },
            { value: 'complaints', label: 'Complaints' }, { value: 'enquiries', label: 'Enquiries' }, { value: 'security', label: 'Security' }, { value: 'settings', label: 'Where members pay' }]} />
      )}
      {v === 'performance' && finance && <FinanceInsights onOpen={go} />}
      {(v === 'performance' || v === 'results') && <PerformancePanel />}
      {v === 'complaints' && <ComplaintsPanel mode="staff" resolve />}
      {v === 'officers' && (
      <Card>
        <Field label="Add a field officer by phone" value={officer} onChangeText={setOfficer} keyboardType="phone-pad" placeholder="0712 345 678" />
        {officerError && <ErrorText>{officerError}</ErrorText>}
        {officerMsg && <Body>{officerMsg}</Body>}
        <Button label="Add field officer" variant="ghost" icon="person-add-outline" onPress={addOfficer} />
      </Card>
      )}
      {v === 'officers' && <><FacilitationPanel finance={finance} /><Heading>All-time activity</Heading><OfficersPanel /></>}
      {(v === 'enquiries' || (!finance && v === 'complaints')) && <EnquiriesPanel />}
      {v === 'security' && <SecurityPanel />}
      {v === 'staff' && <StaffPanel />}
      {v === 'investors' && finance && <InvestorsAdmin />}

      {v === 'members' && (
        <Pressable accessibilityRole="button" onPress={() => router.push('/members')}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, borderRadius: 999, paddingHorizontal: 16, height: 50, borderWidth: 1, borderColor: colors.line, opacity: pressed ? 0.85 : 1 })}>
          <Ionicons name="search" size={18} color={colors.muted} />
          <Text style={{ flex: 1, color: '#9AA8A2', fontSize: 16 }}>Find any member</Text>
        </Pressable>
      )}
      {v === 'members' && (
        <>
          <Heading>{`Waiting for review (${members.length})`}</Heading>
          {members.length === 0 && <Body muted>Nobody is waiting for review.</Body>}
          {members.length > 0 && (
            <Card>
              {members.map((m, i) => {
                const initials = (m.full_name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
                return (
                  <Pressable key={m.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/admin/member/[id]', params: { id: m.id } })}
                    style={({ pressed }) => [{ paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }, i > 0 && { borderTopWidth: 1, borderTopColor: colors.line }, pressed && { opacity: 0.7 }]}>
                    <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.greenSoft, alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ fontFamily: fonts.display, color: colors.green, fontSize: 15 }}>{initials}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontWeight: '700', color: colors.ink, fontSize: 15 }} numberOfLines={1}>{m.full_name ?? 'No name'}</Text>
                      <Text style={{ color: colors.muted, fontSize: 13 }} numberOfLines={1}>{[formatKenyanPhone(m.phone), m.submitted_at ? `sent ${formatDate(m.submitted_at)}` : null].filter(Boolean).join(' · ')}</Text>
                    </View>
                    <Pill label="Review" tone="warn" />
                    <Ionicons name="chevron-forward" size={18} color="#A9B5AF" />
                  </Pressable>
                );
              })}
            </Card>
          )}
        </>
      )}

      {((finance && v === 'in') || (!finance && v === 'collections')) && (
        <>
          {!finance && <OpsCollections />}
          {!finance && remits.length > 0 && <Heading>{`Officer collections waiting for finance (${remits.length})`}</Heading>}
          {finance && !smsOpen && !smsText && (
            <Pressable accessibilityRole="button" onPress={() => setSmsOpen(true)}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, opacity: pressed ? 0.85 : 1 })}>
              <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: '#C8F169', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="chatbox-ellipses-outline" size={20} color="#0A322E" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: colors.ink, fontSize: 15 }}>Paste bank SMS</Text>
                <Text style={{ color: colors.muted, fontSize: 13 }}>Matching payments are confirmed at once.</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#A9B5AF" />
            </Pressable>
          )}
          {smsMsg && !smsOpen && <Body>{smsMsg}</Body>}
          {finance && (smsOpen || !!smsText) && <Card>
            <Heading>Paste bank SMS</Heading>
            <Body muted>{`Payments whose code and amount match are confirmed at once. From ${formatKsh(dualMin)}, a second admin also approves.`}</Body>
            <Field label="" value={smsText} onChangeText={setSmsText} multiline numberOfLines={5}
              placeholder="Paste KCB or M-Pesa messages here" />
            {parsed.map((r) => <Row key={r.mpesa_ref} label={`${r.mpesa_ref} · ${r.account === 'gab' ? 'old GAB account' : 'KCB'}`} value={formatKsh(r.amount_minor)} />)}
            {smsMsg && <Body>{smsMsg}</Body>}
            {parsed.length > 0 && <Button label={`Save ${parsed.length} and match`} onPress={async () => { await saveReceipts(); setSmsOpen(false); }} loading={smsBusy} />}
            <Button label="Close" variant="ghost" onPress={() => { setSmsOpen(false); setSmsText(''); }} />
          </Card>}
          {finance && <NewClients finance stage="in" title="New clients to approve" />}
          {finance && needOffer.length > 0 && <Heading>{`Make the offer (${needOffer.length})`}</Heading>}
          {finance && needOffer.map(orderCard)}
          {finance && (claims.length > 0 || remits.length > 0) && <Heading>{`Not matched yet (${claims.length + remits.length})`}</Heading>}
          {finance && (claims.length > 0 || remits.length > 0) && <Body muted>Confirm each one after finding it on the KCB statement.</Body>}
          {finance && pickable.length > 1 && (
            <Card>
              <Heading>Confirm several at once</Heading>
              <Body muted>Tick the ones you found on the KCB statement.</Body>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <Button label={`Tick all ${pickable.length}`} variant="ghost" onPress={() => setPicked(new Set(pickable))} />
                {picked.size > 0 && <Button label="Clear" variant="ghost" onPress={() => setPicked(new Set())} />}
              </View>
              <Button label={picked.size ? `Confirm ${picked.size} ticked · ${formatKsh(pickedTotal)}` : 'Tick payments below first'}
                icon="checkmark-done-outline" onPress={confirmPicked} loading={claimBusy === 'batch'} disabled={picked.size === 0} />
            </Card>
          )}
          {batchMsg && <Body>{batchMsg}</Body>}
          {finance && claims.length === 0 && remits.length === 0 && <Body muted>Nothing waiting to match.</Body>}
          {remits.map((r) => (
            <Card key={r.id}>
              {canRemit(r) && pickable.length > 1 && <Tick k={'r:' + r.id} />}
              <Text style={{ fontWeight: '800', color: colors.ink }}>{`Collection from ${r.officer?.full_name ?? formatKenyanPhone(r.officer?.phone ?? r.officer_phone ?? '')}`}</Text>
              <Body>{`${formatKsh(r.amount_minor)} · sent ${formatDate(r.submitted_at)}`}</Body>
              {r.remittance_payments.map((p) => (
                <Row key={p.mpesa_ref} label={`${p.mpesa_ref} · ${p.paid_to === 'gab' ? 'old GAB account' : 'KCB'}`} value={formatKsh(p.amount_minor)} />
              ))}
              {r.remittance_lines.map((l, i) => (
                <Row key={i} label={`${l.profiles?.full_name ?? l.member_name ?? (l.profiles ? formatKenyanPhone(l.profiles.phone) : 'Member')}${!l.profiles ? ' (not on the app yet)' : ''} · ${l.item === 'repayment' ? `Repayment ${l.stock_requests?.ref ?? ''}` : ({ registration: 'Registration', passbook: 'Passbook', savings: 'Savings', maintenance: 'Maintenance' } as Record<string, string>)[l.item]}`}
                  value={formatKsh(l.amount_minor)} />
              ))}
              {r.first_approved_by && <Pill label={r.first_approved_by === me ? 'You approved this. A second admin must confirm it' : 'Approved once. Needs your second approval'} tone="warn" />}
              {finance && r.entered_by === me && !owner && <Pill label="You recorded this, so another admin must confirm it" tone="warn" />}
              {finance && (owner || (r.entered_by !== me && r.first_approved_by !== me)) && (
                <Button label={r.amount_minor >= dualMin && !r.first_approved_by && !owner ? 'Approve (1 of 2): it is on the statement'
                  : r.remittance_payments.some((p) => p.paid_to === 'gab') ? 'Confirm, every payment is on the statements' : 'Confirm, it is on the KCB statement'}
                  onPress={() => reviewRemit(r, true)} loading={claimBusy === r.id + 'true'} />
              )}
              {finance ? (
<>{rejecting === r.id ? (
                <>
                  <Field label="Why reject?" value={rejectNote[r.id] ?? ''} onChangeText={(v) => setRejectNote((n) => ({ ...n, [r.id]: v }))} placeholder="e.g. not found on the KCB statement" />
                  <Button label="Reject" variant="ghost" onPress={() => reviewRemit(r, false)} loading={claimBusy === r.id + 'false'} />
                </>
              ) : <Button label="Reject…" variant="ghost" onPress={() => setRejecting(r.id)} />}</>
              ) : <Pill label="Waiting for finance to confirm" tone="warn" />}
            </Card>
          ))}
          {finance && claims.map((c) => (
            <Card key={c.id}>
              {canClaim(c) && pickable.length > 1 && <Tick k={'c:' + c.id} />}
              <Text style={{ fontWeight: '800', color: colors.ink }}>{c.profiles?.full_name ?? (c.profiles ? formatKenyanPhone(c.profiles.phone) : 'Member')}</Text>
              <Body>{`${formatKsh(c.amount_minor)} · ${c.mpesa_ref}`}</Body>
              <Body muted>{`For: ${c.member_fees ? (c.member_fees.kind === 'registration' ? 'Registration' : 'Upfront payment') : `Instalment, order ${c.stock_requests?.ref ?? ''}`} · sent ${formatDate(c.submitted_at)}`}</Body>
              {c.first_approved_by && <Pill label={c.first_approved_by === me ? 'You approved this. A second admin must confirm it' : 'Approved once. Needs your second approval'} tone="warn" />}
              {(owner || c.first_approved_by !== me) && (
                <Button label={c.amount_minor >= dualMin && !c.first_approved_by && !owner ? 'Approve (1 of 2): it is on the KCB statement' : 'Confirm, it is on the KCB statement'}
                  onPress={() => reviewClaim(c, true)} loading={claimBusy === c.id + 'true'} />
              )}
              {rejecting === c.id ? (
                <>
                  <Field label="Why reject?" value={rejectNote[c.id] ?? ''} onChangeText={(v) => setRejectNote((n) => ({ ...n, [c.id]: v }))} placeholder="e.g. not found on the KCB statement" />
                  <Button label="Reject" variant="ghost" onPress={() => reviewClaim(c, false)} loading={claimBusy === c.id + 'false'} />
                </>
              ) : <Button label="Reject…" variant="ghost" onPress={() => setRejecting(c.id)} />}
            </Card>
          ))}
          {claimError && <ErrorText>{claimError}</ErrorText>}
        </>
      )}
      {finance && v === 'settings' && (
        <>
          <Heading>Where members pay</Heading>
          {finance && <Card>
            <Field label="Paybill (KCB merchant is 522533)" value={paybill} onChangeText={setPaybill} keyboardType="number-pad" />
            <Field label="Account number (Pesara's KCB account)" value={accountNo} onChangeText={setAccountNo} keyboardType="number-pad" />
            {payMsg && <Body>{payMsg}</Body>}
            <Button label="Save payment details" variant="ghost" onPress={savePaymentDetails} />
          </Card>}
        </>
      )}

      {v === 'out' && finance && (
        <>
          <NewClients finance stage="out" title="New clients to pay out" />
          {toPay.length > 0 && <Heading>{`Pay the supplier (${toPay.length})`}</Heading>}
          {toPay.map(orderCard)}
          {withdrawals.length > 0 && <Heading>{`Savings withdrawals (${withdrawals.length})`}</Heading>}
          {finance && withdrawals.map((w) => (
            <Card key={w.id}>
              <Text style={{ fontWeight: '800', color: colors.ink }}>{w.profiles?.full_name ?? (w.profiles ? formatKenyanPhone(w.profiles.phone) : 'Member')}</Text>
              <Body>{`Savings withdrawal: ${formatKsh(w.amount_minor)} to ${w.profiles ? formatKenyanPhone(w.profiles.phone) : 'their M-Pesa'}`}</Body>
              <Body muted>{`Asked ${formatDate(w.requested_at)}. Send it from KCB to their M-Pesa, then enter the reference.`}</Body>
              <Field label="Payout reference" value={payoutRef[w.id] ?? ''} onChangeText={(v) => setPayoutRef((n) => ({ ...n, [w.id]: v }))} autoCapitalize="characters" />
              <Button label="Paid out" onPress={() => decideWithdrawal(w, true)} loading={claimBusy === w.id + 'true'} />
              {rejecting === w.id ? (
                <>
                  <Field label="Why reject?" value={rejectNote[w.id] ?? ''} onChangeText={(v) => setRejectNote((n) => ({ ...n, [w.id]: v }))} placeholder="e.g. not found on the KCB statement" />
                  <Button label="Reject" variant="ghost" onPress={() => decideWithdrawal(w, false)} loading={claimBusy === w.id + 'false'} />
                </>
              ) : <Button label="Reject…" variant="ghost" onPress={() => setRejecting(w.id)} />}
            </Card>
          ))}
          {claimError && <ErrorText>{claimError}</ErrorText>}
          {toPay.length === 0 && withdrawals.length === 0 && <Body muted>Nothing to pay out right now.</Body>}
          {waitUp.length > 0 && <Heading>{`Waiting for the client's upfront (${waitUp.length})`}</Heading>}
          {waitUp.map(orderCard)}
          {others.length > 0 && (
            <Pressable onPress={() => setShowOthers(!showOthers)} accessibilityRole="button" style={{ paddingVertical: 8 }}>
              <Text style={{ color: colors.green, fontWeight: '700' }}>{showOthers ? 'Hide other open orders' : `Other open orders (${others.length})`}</Text>
            </Pressable>
          )}
          {showOthers && STOCK_QUEUE.filter((x) => !['requested', 'accepted'].includes(x)).map((st) => {
            const list = sortX(others.filter((o) => o.status === st));
            if (!list.length) return null;
            return <View key={st} style={{ gap: 12 }}><Heading>{STATUS_LABEL[st]}</Heading>{list.map(orderCard)}</View>;
          })}
        </>
      )}
    </>
  );
  return wide
    ? <AdminDesk tabs={adminTabs} value={tab} onChange={pick} name={profile?.full_name ?? 'Pesara'} role={owner ? 'Owner' : finance ? 'Finance' : 'Operations'} onRefresh={loadAll}>{body}</AdminDesk>
    : <ScrollScreen title={owner ? 'Pesara' : finance ? 'Finance' : 'Operations'} onRefresh={() => { board.load(); return loadAll(); }}
        top={owner ? <OwnerNumbers b={board.b} /> : (
          <View style={{ gap: 14 }}>
            <View style={{ gap: 2 }}>
              <Text style={{ color: '#F8F6EF', fontSize: 52, lineHeight: 56, fontFamily: fonts.figure }}>{String(topCount)}</Text>
              <Text style={{ color: '#9FC4B9', fontSize: 15 }}>{finance ? (topCount === 1 ? 'thing to do' : 'things to do') : topLabel}</Text>
            </View>
            {finance && (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {([['in', 'Money in', waitingIn, 'to confirm or approve'], ['out', 'Money out', waitingOut, 'to pay']] as const).map(([k, l, n, sub], i) => {
                  const lime = n > 0 && (i === 0 || waitingIn === 0);
                  return (
                    <Pressable key={k} accessibilityRole="button" onPress={() => setTab(k)}
                      style={({ pressed }) => ({ flex: 1, borderRadius: 20, padding: 14, gap: 2, backgroundColor: lime ? '#C8F169' : 'rgba(0,0,0,0.18)', opacity: pressed ? 0.9 : 1,
                        borderWidth: tab === k ? 2 : 0, borderColor: '#F8F6EF' })}>
                      <Text style={{ fontSize: 14, fontWeight: '700', color: lime ? '#0A322E' : '#F8F6EF' }}>{l}</Text>
                      <Text style={{ fontFamily: fonts.figure, fontSize: 30, lineHeight: 34, color: lime ? '#0A322E' : '#F8F6EF' }}>{String(n)}</Text>
                      <Text style={{ fontSize: 12.5, color: lime ? '#0A322E' : '#9FC4B9' }}>{sub}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        )}>{body}</ScrollScreen>;
}
