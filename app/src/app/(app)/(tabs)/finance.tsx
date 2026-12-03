// Finance: what Pesara can buy for you, on what terms, and where your own orders are. Laid out like a
// modern product shelf: one promise up top, the order you have running, each product with its facts,
// and the four steps from asking to paying.
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BRASS, BRASS_SOFT } from '@/components/lux';
import { H } from '@/components/premium';
import { PullScrollView } from '@/components/refresh';
import { Card, Empty, Heading, ListItem, Pill, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { isOpen, useFinancing } from '@/lib/financing';
import { useT } from '@/lib/i18n';
import { formatDate, formatKsh } from '@/lib/money';
import { PRODUCT_ICON, STATUS_LABEL, type FinancingProduct } from '@/lib/types';
import { colors, fonts, space } from '@/theme';

const short = (minor: number) => {
  const k = minor / 100;
  return k >= 1000 ? `${Number.isInteger(k / 1000) ? k / 1000 : (k / 1000).toFixed(1)}k` : String(k);
};

function ProductCard({ p, busy, locked, onPress }: { p: FinancingProduct; busy: boolean; locked: boolean; onPress?: () => void }) {
  const t = useT();
  const qard = p.structure === 'qard';
  const facts = [
    `KSh ${short(p.min_minor)} – ${short(p.max_minor)}`,
    p.max_instalments > 1 ? t('Up to {n} payments', { n: p.max_instalments }) : t('One payment'),
    qard ? t('No profit') : t('Fixed price'),
  ];
  return (
    <Pressable accessibilityRole="button" disabled={!onPress} onPress={onPress}
      style={({ pressed }) => [styles.product, pressed && { opacity: 0.92, transform: [{ scale: 0.995 }] }]}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14 }}>
        <View style={styles.icon}>
          <Ionicons name={`${PRODUCT_ICON[p.code] ?? 'wallet'}-outline` as never} size={22} color={colors.brass} />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={styles.productName}>{t(p.name)}</Text>
          <Text style={styles.productTag}>{t(p.tagline)}</Text>
        </View>
        {onPress ? <Ionicons name="arrow-forward-circle" size={26} color={colors.green} /> : null}
      </View>
      <View style={styles.facts}>
        {facts.map((f, i) => (
          <View key={f} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {i > 0 && <View style={styles.dot} />}
            <Text style={styles.fact}>{f}</Text>
          </View>
        ))}
      </View>
      {(busy || locked || p.requires_3_months || p.guarantor_roles?.length > 0) && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {busy && <Pill label={t('In progress')} tone="warn" />}
          {p.requires_3_months && <Pill label={t('After 3 months of chama savings')} />}
          {p.guarantor_roles?.length > 0 && <Pill label={t('Needs a guarantor')} />}
          {locked && <Pill label={t('Open your account first')} tone="warn" />}
        </View>
      )}
    </Pressable>
  );
}

export default function Finance() {
  const { profile } = useAuth();
  const t = useT();
  const { products, requests, reload } = useFinancing();
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  const active = profile?.status === 'active';
  const open = requests.filter(isOpen);
  const openByProduct = new Set(open.map((r) => r.product_code));
  const nameOf = (code: string) => t(products.find((p) => p.code === code)?.name ?? 'Financing');
  const current = open[0];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }} edges={['top']}>
      <PullScrollView contentContainerStyle={{ padding: space.lg, gap: 16, paddingBottom: 130 }} onRefresh={reload}>
        <Title>{t('Finance')}</Title>

        <View style={styles.hero}>
          <View pointerEvents="none" style={styles.ring} />
          <View pointerEvents="none" style={styles.ring2} />
          <Text style={styles.heroTitle}>{t('What can Pesara buy for you?')}</Text>
          <Text style={styles.heroBody}>{t('Pesara buys it, then sells it to you at one price agreed before you say yes. You pay it off in small instalments.')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {[t('No interest'), t('No late fees'), t('Price fixed upfront')].map((x) => (
              <View key={x} style={styles.chip}>
                <Ionicons name="checkmark" size={13} color="#D2B27C" />
                <Text style={styles.chipText}>{x}</Text>
              </View>
            ))}
          </View>
          <Pressable accessibilityRole="button" onPress={() => router.push('/calculator')} style={({ pressed }) => [styles.heroLink, pressed && { opacity: 0.8 }]}>
            <Ionicons name="calculator-outline" size={17} color={H.gold} />
            <Text style={{ color: H.gold, fontWeight: '700', fontSize: 14 }}>{t('Work out a price first')}</Text>
          </Pressable>
        </View>

        {current && (
          <Card onPress={() => router.push({ pathname: '/finance/[id]', params: { id: current.id } })} style={{ borderWidth: 1, borderColor: BRASS }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: current.status === 'offered' ? colors.yellow : colors.good }} />
              <Text style={{ flex: 1, color: colors.muted, fontWeight: '700', fontSize: 12.5 }}>{t('Your order now')}</Text>
              <Text style={{ color: colors.muted, fontSize: 12.5 }}>{current.ref}</Text>
            </View>
            <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.ink }}>{nameOf(current.product_code)}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Pill label={t(STATUS_LABEL[current.status])} tone={current.status === 'offered' ? 'warn' : 'good'} />
              <Text style={{ fontFamily: fonts.figure, fontSize: 22, color: colors.ink }}>{formatKsh(current.sale_price_minor ?? current.requested_total_minor)}</Text>
            </View>
          </Card>
        )}

        <Heading>{t('Choose what you need')}</Heading>
        {products.map((p) => {
          const busy = openByProduct.has(p.code);
          return (
            <ProductCard key={p.code} p={p} busy={busy} locked={!active}
              onPress={active && !busy ? () => router.push({ pathname: '/finance/apply', params: { product: p.code } }) : undefined} />
          );
        })}

        <Heading>{t('How it works')}</Heading>
        <Card>
          {[
            [t('Ask'), t('Tell us what you need and the seller. It takes about two minutes.')],
            [t('Get your price'), t('Pesara checks with the seller and sends one fixed price by SMS.')],
            [t('Pay the deposit and sign'), t('You pay the deposit and processing fee, and sign with a code.')],
            [t('Pesara buys, you pay in instalments'), t('Pesara pays the seller directly. Then you pay your instalments, the first one a week later.')],
          ].map(([title, body], i) => (
            <View key={title} style={{ flexDirection: 'row', gap: 12, paddingVertical: 8 }}>
              <View style={styles.step}><Text style={styles.stepNo}>{i + 1}</Text></View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontWeight: '700', color: colors.ink, fontSize: 15 }}>{title}</Text>
                <Text style={{ color: colors.muted, fontSize: 13.5, lineHeight: 19 }}>{body}</Text>
              </View>
            </View>
          ))}
        </Card>

        <Heading>{t('My orders')}</Heading>
        <Card>
          {requests.length === 0 ? (
            <Empty icon="folder-open-outline" title={t('No orders yet')} body={t('Choose what you need above to start. It takes about two minutes.')} />
          ) : (
            requests.map((r) => (
              <ListItem
                key={r.id}
                icon={PRODUCT_ICON[r.product_code] ?? 'wallet'}
                tone={r.status === 'offered' ? 'yellow' : 'green'}
                title={nameOf(r.product_code)}
                subtitle={`${t(STATUS_LABEL[r.status])} · ${r.ref} · ${formatDate(r.created_at)}`}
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
  hero: { backgroundColor: H.bg, borderRadius: 26, padding: 22, gap: 12, overflow: 'hidden', borderWidth: 1, borderColor: BRASS },
  ring: { position: 'absolute', right: -70, top: -70, width: 190, height: 190, borderRadius: 95, borderWidth: 1, borderColor: 'rgba(210,178,124,0.38)' },
  ring2: { position: 'absolute', right: -40, top: -40, width: 130, height: 130, borderRadius: 65, borderWidth: 1, borderColor: 'rgba(210,178,124,0.22)' },
  heroTitle: { color: H.cream, fontFamily: fonts.figure, fontSize: 26, lineHeight: 31, letterSpacing: -0.3, maxWidth: 300 },
  heroBody: { color: H.soft, fontSize: 14.5, lineHeight: 21 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: BRASS_SOFT, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  chipText: { color: H.cream, fontSize: 12.5, fontWeight: '600' },
  heroLink: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingTop: 4 },
  product: { backgroundColor: colors.card, borderRadius: 22, padding: 18, gap: 12, borderWidth: 1, borderColor: colors.line },
  icon: { width: 46, height: 46, borderRadius: 23, borderWidth: 1, borderColor: BRASS, alignItems: 'center', justifyContent: 'center' },
  productName: { fontFamily: fonts.display, fontSize: 18, color: colors.ink },
  productTag: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 6, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 12 },
  fact: { fontSize: 13, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.brass },
  step: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: BRASS, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  stepNo: { fontFamily: fonts.figure, fontSize: 15, color: colors.brass },
});
