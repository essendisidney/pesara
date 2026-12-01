import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PullScrollView } from '@/components/refresh';
import { Card, Empty, Heading, IconCircle, ListItem, Pill, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { isOpen, useFinancing } from '@/lib/financing';
import { formatDate, formatKsh } from '@/lib/money';
import { PRODUCT_ICON, STATUS_LABEL } from '@/lib/types';
import { colors, space } from '@/theme';
import { useT } from '@/lib/i18n';

export default function Finance() {
  const { profile } = useAuth();
  const t = useT();
  const { products, requests, reload } = useFinancing();
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  const active = profile?.status === 'active';
  const openByProduct = new Set(requests.filter(isOpen).map((r) => r.product_code));
  const nameOf = (code: string) => t(products.find((p) => p.code === code)?.name ?? 'Financing');

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top']}>
      <PullScrollView contentContainerStyle={{ padding: space.lg, gap: 14, paddingBottom: 120 }} onRefresh={reload}>
        <Title>{t('Finance')}</Title>
        <Text style={styles.lead}>{t('No interest. One fixed price, agreed before you say yes, and no penalties if you pay late.')}</Text>

        {products.map((p) => {
          const busy = openByProduct.has(p.code);
          return (
            <Card
              key={p.code}
              onPress={active && !busy ? () => router.push({ pathname: '/finance/apply', params: { product: p.code } }) : undefined}>
              <View style={styles.productTop}>
                <IconCircle name={PRODUCT_ICON[p.code] ?? 'wallet'} tone={p.structure === 'qard' ? 'yellow' : 'green'} size={52} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.productName}>{t(p.name)}</Text>
                  <Text style={styles.productTag}>{t(p.tagline)}</Text>
                </View>
                {active && !busy && <Ionicons name="chevron-forward" size={20} color="#B5BEB9" />}
              </View>
              <View style={styles.productFoot}>
                <Text style={styles.range}>{formatKsh(p.min_minor)} – {formatKsh(p.max_minor)}</Text>
                {p.structure === 'qard' ? <Pill label={t('0% · no profit')} tone="good" /> : <Pill label={t('Fixed price')} />}
                {busy && <Pill label={t('In progress')} tone="warn" />}
              </View>
            </Card>
          );
        })}
        {!active && <Text style={styles.lead}>{t('Open your account from the Home tab to request financing.')}</Text>}

        <Heading>{t('My requests')}</Heading>
        <Card>
          {requests.length === 0 ? (
            <Empty icon="folder-open-outline" title={t('No requests yet')} body={t('Pick a product above to start. It takes about two minutes.')} />
          ) : (
            requests.map((r) => (
              <ListItem
                key={r.id}
                icon={PRODUCT_ICON[r.product_code] ?? 'wallet'}
                tone={r.status === 'offered' ? 'yellow' : 'green'}
                title={`${nameOf(r.product_code)} · ${r.ref}`}
                subtitle={`${t(STATUS_LABEL[r.status])} · ${formatDate(r.created_at)}`}
                right={formatKsh(r.sale_price_minor ?? r.requested_total_minor)}
                onPress={() => router.push({ pathname: '/finance/[id]', params: { id: r.id } })}
              />
            ))
          )}
        </Card>
      </PullScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  lead: { fontSize: 15, color: colors.muted, lineHeight: 22 },
  productTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  productName: { fontSize: 18, fontWeight: '800', color: colors.ink },
  productTag: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  productFoot: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 6 },
  range: { fontSize: 14, fontWeight: '700', color: colors.ink, marginRight: 4 },
});
