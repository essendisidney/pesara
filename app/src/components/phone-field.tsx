// Kenyan phone input: +254 is fixed, the number is spaced as it is typed, and pasting 07…, 01… or +254… all work.
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { colors } from '@/theme';

/** Keep only the 9 local digits (7XX XXX XXX or 1XX XXX XXX). */
export function localDigits(input: string): string {
  let d = input.replace(/\D/g, '');
  if (d.startsWith('254')) d = d.slice(3);
  if (d.startsWith('0')) d = d.slice(1);
  return d.slice(0, 9);
}
const spaced = (d: string) => [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)].filter(Boolean).join(' ');

export function PhoneField({ digits, onChange, onSubmit, dark, autoFocus }: {
  digits: string; onChange: (d: string) => void; onSubmit?: () => void; dark?: boolean; autoFocus?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[s.box, dark && s.boxDark, focused && { borderColor: colors.yellow }]}>
      <View style={[s.prefix, dark && { borderRightColor: 'rgba(255,255,255,0.18)' }]}>
        <Text style={[s.prefixText, dark && { color: '#fff' }]}>🇰🇪 +254</Text>
      </View>
      <TextInput
        value={spaced(digits)}
        onChangeText={(v) => onChange(localDigits(v))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onSubmitEditing={onSubmit}
        placeholder="712 345 678"
        placeholderTextColor={dark ? 'rgba(255,255,255,0.4)' : '#9AA8A2'}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        returnKeyType="go"
        autoFocus={autoFocus}
        maxLength={16}
        accessibilityLabel="Phone number"
        style={[s.input, dark && { color: '#fff' }, { outlineWidth: 0 } as object]}
      />
    </View>
  );
}

const s = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', height: 58, borderRadius: 16, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.card, overflow: 'hidden' },
  boxDark: { backgroundColor: 'rgba(255,255,255,0.08)', borderColor: 'rgba(255,255,255,0.18)' },
  prefix: { flexShrink: 0, paddingHorizontal: 14, height: '100%', justifyContent: 'center', borderRightWidth: 1, borderRightColor: colors.line },
  prefixText: { fontSize: 17, fontWeight: '700', color: colors.ink },
  input: { flex: 1, minWidth: 0, width: 0, height: '100%', paddingHorizontal: 14, fontSize: 20, fontWeight: '700', letterSpacing: 1, color: colors.ink },
});
