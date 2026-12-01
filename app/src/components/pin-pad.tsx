import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/theme';
import { tr } from '@/lib/i18n';

type Props = {
  value: string;
  onChange: (v: string) => void;
  length?: number;
  onBiometric?: () => void;
  error?: boolean;
};

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'bio', '0', 'del'];

export function PinDots({ value, length = 4, error }: { value: string; length?: number; error?: boolean }) {
  return (
    <View style={styles.dots} accessibilityLabel={`${value.length} of ${length} digits entered`}>
      {Array.from({ length }).map((_, i) => (
        <View
          key={i}
          style={[styles.dot, i < value.length && styles.dotOn, error && { borderColor: colors.danger, backgroundColor: i < value.length ? colors.danger : 'transparent' }]}
        />
      ))}
    </View>
  );
}

export function PinPad({ value, onChange, length = 4, onBiometric }: Props) {
  function press(k: string) {
    if (k === 'del') return onChange(value.slice(0, -1));
    if (k === 'bio') return onBiometric?.();
    if (value.length < length) onChange(value + k);
  }
  return (
    <View style={styles.pad}>
      {KEYS.map((k) => {
        if (k === 'bio' && !onBiometric) return <View key={k} style={styles.key} />;
        return (
          <Pressable
            key={k}
            accessibilityRole="button"
            accessibilityLabel={k === 'del' ? tr('Delete') : k === 'bio' ? tr('Use fingerprint or face') : k}
            onPress={() => press(k)}
            style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}>
            {k === 'del' ? (
              <Ionicons name="backspace-outline" size={26} color="#fff" />
            ) : k === 'bio' ? (
              <Ionicons name="finger-print" size={30} color={colors.yellow} />
            ) : (
              <Text style={styles.keyText}>{k}</Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  dots: { flexDirection: 'row', gap: 18, justifyContent: 'center', marginVertical: 28 },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: 'rgba(255,255,255,0.6)' },
  dotOn: { backgroundColor: colors.yellow, borderColor: colors.yellow },
  pad: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', rowGap: 14, columnGap: 28, maxWidth: 300, alignSelf: 'center' },
  key: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  keyPressed: { backgroundColor: 'rgba(255,255,255,0.12)' },
  keyText: { color: '#fff', fontSize: 30, fontWeight: '500' },
});
