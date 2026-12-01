// Admin → Performance: month by month. Every measure for each month side by side, with the change
// between the last two complete months, then the same for each field officer.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { DownloadButton } from '@/components/download-button';
import { Body, Card, Heading, Loading, Segmented, Table } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { changeHead, columnHeads, comparedMonths, loadMonthly, MonthlyReport, OFFICER_HEAD, officerLines, sections } from '@/lib/monthly';
import { downloadMonthlyReport } from '@/lib/pdf';
import { formatKenyanPhone } from '@/lib/phone';
import { colors } from '@/theme';

const TONE = { good: colors.good, bad: colors.danger, neutral: colors.ink };

export function MonthlyPanel() {
  const [months, setMonths] = useState<'3' | '6' | '12'>('6');
  const [r, setR] = useState<MonthlyReport | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    loadMonthly(Number(months)).then((d) => { setErr(null); setR(d); }).catch((e: { message?: string }) => setErr(friendlyError(e) ?? 'Could not load the monthly figures.'));
  }, [months]));

  if (err) return <Body muted>{err}</Body>;
  if (!r) return <Loading />;

  const heads = columnHeads(r);
  const width = 150 + heads.length * 78 + 92;
  const running = r.months.find((m) => m.running);

  return (
    <>
      <Heading>Month by month</Heading>
      <Segmented label="Show the last" value={months} onChange={setMonths}
        options={[{ value: '3', label: '3 months' }, { value: '6', label: '6 months' }, { value: '12', label: '12 months' }]} />
      <Body muted>
        {`The change column compares ${changeHead(r)}${comparedMonths(r).partial ? '' : ', the last two full months'}.${running ? ` * ${heads[heads.length - 1].replace('*', '')} is still running (${running.days} day${running.days === 1 ? '' : 's'} so far).` : ''}`}
      </Body>
      {sections(r).map((s) => (
        <Card key={s.title}>
          <Text style={{ fontWeight: '700', color: colors.ink }}>{s.title}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ width }}>
              <Table
                columns={[{ label: '' }, ...heads.map((h) => ({ label: h, width: 78 })), { label: 'Change', width: 92 }]}
                rows={s.lines.map((l) => ({
                  key: l.label,
                  cells: [l.label, ...l.values, <Text key="c" style={{ color: TONE[l.tone], fontWeight: '700' }}>{l.change}</Text>],
                }))}
              />
            </View>
          </ScrollView>
        </Card>
      ))}

      <Heading>Field officers, month by month</Heading>
      {r.officers.length === 0 && <Body muted>No officer has members or orders in these months yet.</Body>}
      {r.officers.map((o) => (
        <Card key={o.phone}>
          <Text style={{ fontWeight: '800', color: colors.ink }}>{o.name ?? formatKenyanPhone(o.phone)}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ width: 96 + 6 * 74 }}>
              <Table columns={OFFICER_HEAD.map((h, i) => (i === 0 ? { label: h } : { label: h, width: 74 }))}
                rows={officerLines(o).map((l) => ({ key: l.month, cells: l.cells }))} />
            </View>
          </ScrollView>
        </Card>
      ))}
      <Body muted>Joined: members the officer registered. Bought: stock paid for. On due: share of payments due that month that has been paid. Overdue: unpaid at month end.</Body>
      <DownloadButton label="Download month-by-month report (PDF)" run={() => downloadMonthlyReport(Number(months))} />
    </>
  );
}
