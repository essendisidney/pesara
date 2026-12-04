// The investor dashboard: the investor's own account first (when there is one), then the pool, the
// stock book it funds, repayments and default rates, and how each month's orders are doing.
import { ScrollView, Text, View } from 'react-native';

import { Stat } from '@/components/admin-panels';
import { DownloadButton } from '@/components/download-button';
import { Body, Card, Heading, Row, Table } from '@/components/ui';
import { headline, InvestorView, monthName, MOVEMENT, pct, ratio, shillings } from '@/lib/investor';
import { formatDate, formatKsh } from '@/lib/money';
import { downloadInvestorStatement } from '@/lib/pdf';
import { colors } from '@/theme';

export function InvestorDashboard({ v, hideTop }: { v: InvestorView; hideTop?: boolean }) {
  const a = v.account;
  const owed = a ? Number(a.profit_minor) - Number(a.profit_paid_minor) : 0;
  return (
    <>
      {a && (
        <>
          {!hideTop && <Heading>{v.admin ? a.name : 'Your investment'}</Heading>}
          {!hideTop && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Stat dark icon="wallet" label="Your capital" value={formatKsh(a.capital_minor)} note={a.since ? `Since ${formatDate(a.since)}` : 'No money in yet'} />
            <Stat dark icon="trending-up" label="Profit earned" value={formatKsh(a.profit_minor)} note={owed > 0 ? `${formatKsh(owed)} not yet paid to you` : 'All paid out'} />
            <Stat icon="pie-chart" label="Your share of the book" value={pct(a.portion_now, 1)} note={`You receive ${Number(a.profit_share_pct)}% of the profit on your share`} />
            <Stat icon="stats-chart" label="Return a year" value={a.annual_return_pct == null ? '—' : `${a.annual_return_pct}%`} note={a.annual_return_pct == null ? 'Shown after the first month is shared out' : 'Profit over average capital, annualised'} />
          </View>}
          <Card>
            <Row label="Capital paid in" value={formatKsh(a.capital_in_minor)} />
            <Row label="Capital returned" value={formatKsh(a.capital_out_minor)} />
            <Row label="Write-offs borne" value={formatKsh(a.losses_minor)} />
            <Row label="Capital now" value={formatKsh(a.capital_minor)} strong />
            <Row label="Profit earned · paid" value={`${formatKsh(a.profit_minor)} · ${formatKsh(a.profit_paid_minor)}`} />
            {a.agreement_ref && <Row label="Agreement" value={a.agreement_ref} />}
          </Card>
          {a.allocations.length > 0 && (
            <Card>
              <Text style={{ fontWeight: '700', color: colors.ink }}>Profit by month</Text>
              <Table
                columns={[{ label: 'Month' }, { label: 'Share', width: 64 }, { label: 'Pool profit', width: 86 }, { label: 'Yours', width: 78 }, { label: 'Loss', width: 64 }]}
                rows={a.allocations.map((x) => ({ key: x.period, cells: [monthName(x.period), pct(Number(x.portion), 1), shillings(x.pool_profit_minor), shillings(x.profit_minor), shillings(x.loss_minor)] }))}
              />
            </Card>
          )}
          {a.movements.length > 0 && (
            <Card>
              <Text style={{ fontWeight: '700', color: colors.ink }}>Money in and out</Text>
              <Table columns={[{ label: 'Date' }, { label: 'What', width: 120, align: 'left' }, { label: 'KSh', width: 90 }]}
                rows={a.movements.map((m) => ({ key: m.reference, sub: m.reference, cells: [formatDate(m.date), MOVEMENT[m.kind], shillings(m.amount_minor)] }))} />
            </Card>
          )}
          <DownloadButton label="Download investor statement (PDF)" run={() => downloadInvestorStatement(v.admin ? a.id : null)} />
        </>
      )}

      <Heading>The pool</Heading>
      <Card>
        <Row label="Investors" value={String(v.pool.investors)} />
        <Row label="Investor capital" value={formatKsh(v.pool.capital_minor)} />
        <Row label="Money out on stock orders" value={formatKsh(v.pool.book_minor)} />
        <Row label="Capital at work" value={`${formatKsh(v.pool.deployed_minor)} · ${pct(ratio(v.pool.deployed_minor, v.pool.capital_minor))}`} />
        {Number(v.pool.idle_minor) > 0 && <Row label="Capital waiting for orders" value={formatKsh(v.pool.idle_minor)} />}
      </Card>
      <Body muted>Money out on orders is what members still owe, less the profit not yet earned. Capital waiting for orders earns nothing until it is used.</Body>

      <Heading>Repayments and defaults</Heading>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {headline(v).map((h, i) => <Stat key={h.key} dark={i < 2} label={h.label} value={h.value} note={h.note} />)}
      </View>
      <Card>
        <Row label="Late 1+ days" value={`${formatKsh(v.risk.par1_minor)} · ${pct(ratio(v.risk.par1_minor, v.portfolio.outstanding_minor), 1)}`} />
        <Row label="Late 7+ days" value={`${formatKsh(v.risk.par7_minor)} · ${pct(ratio(v.risk.par7_minor, v.portfolio.outstanding_minor), 1)}`} />
        <Row label="Late 30+ days" value={`${formatKsh(v.risk.par30_minor)} · ${pct(ratio(v.risk.par30_minor, v.portfolio.outstanding_minor), 1)}`} />
        <Row label="Recovered after 30+ days late" value={String(v.risk.recovered_orders)} />
        <Row label="Written off" value={`${v.risk.written_off_orders} · ${formatKsh(v.risk.written_off_minor)}`} />
      </Card>
      <Body muted>{`An order is in default when a payment is more than ${v.risk.default_days} days late, or it is written off. Pesara charges no interest and no late fees, so lateness never adds to what a member owes.`}</Body>

      <Heading>The stock book</Heading>
      <Card>
        <Row label="Orders funded" value={`${v.portfolio.orders} · ${v.portfolio.open_orders} still being paid`} />
        <Row label="Members financed" value={`${v.portfolio.members} · ${v.portfolio.repeat_members} came back`} />
        <Row label="Stock bought" value={formatKsh(v.portfolio.disbursed_minor)} />
        <Row label="Average order" value={formatKsh(v.portfolio.avg_order_minor)} />
        <Row label="Members agreed to pay" value={formatKsh(v.portfolio.financed_minor)} />
        <Row label="Repaid so far" value={formatKsh(v.portfolio.repaid_minor)} />
        <Row label="Still owed" value={formatKsh(v.portfolio.outstanding_minor)} strong />
      </Card>

      {v.vintages.length > 0 && (
        <Card>
          <Text style={{ fontWeight: '700', color: colors.ink }}>By the month the stock was bought</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ width: 110 + 5 * 80 }}>
              <Table
                columns={[{ label: 'Month' }, { label: 'Orders', width: 80 }, { label: 'Bought', width: 80 }, { label: 'Repaid', width: 80 }, { label: 'In default', width: 80 }, { label: 'Written off', width: 80 }]}
                rows={v.vintages.map((x) => ({ key: x.month, cells: [monthName(x.month), String(x.orders), shillings(x.disbursed_minor),
                  pct(ratio(x.repaid_minor, x.financed_minor)), `${x.late30_orders} · ${shillings(x.defaulted_minor)}`, shillings(x.written_off_minor)] }))}
              />
            </View>
          </ScrollView>
        </Card>
      )}
      <Body muted>{`Figures as of ${formatDate(v.as_of)}, straight from Pesara's records and books.`}</Body>
    </>
  );
}
