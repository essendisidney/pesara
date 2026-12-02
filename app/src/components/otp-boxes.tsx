// Six code boxes over one hidden input, so typing, pasting and the phone's SMS autofill all work.
import { useRef, type ComponentRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { colors } from '@/theme';

export function OtpBoxes({ value, onChange, error, autoFocus = true }: { value: string; onChange: (v: string) => void; error?: boolean; autoFocus?: boolean }) {
  const ref = useRef<ComponentRef<typeof TextInput>>(null);
  return (
    <Pressable onPress={() => ref.current?.focus()} style={s.row} accessibilityLabel="6-digit code">
      {Array.from({ length: 6 }, (_, i) => {
        const active = i === Math.min(value.length, 5);
        return (
          <View key={i} style={[s.cell, value[i] && s.filled, active && s.active, error && s.error]}>
            <Text style={s.digit}>{value[i] ?? ''}</Text>
          </View>
        );
      })}
      <TextInput
        ref={ref}
        value={value}
        onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad"
        autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
        textContentType="oneTimeCode"
        maxLength={6}
        autoFocus={autoFocus}
        caretHidden
        style={s.hidden}
      />
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, position: 'relative' },
  cell: { flex: 1, maxWidth: 54, aspectRatio: 0.82, borderRadius: 14, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  filled: { borderColor: colors.green },
  active: { borderColor: colors.yellow, borderWidth: 2 },
  error: { borderColor: colors.danger },
  digit: { fontSize: 26, fontWeight: '800', color: colors.ink },
  // Covers the boxes so a tap or a paste lands in the input; invisible but still focusable for autofill.
  hidden: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.011, color: 'transparent', fontSize: 1 },
});
