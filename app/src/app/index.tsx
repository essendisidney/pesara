import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Text, View } from 'react-native';

import { Body, Button, Mark, Screen, Title } from '@/components/ui';
import { colors } from '@/theme';

export default function Welcome() {
  return (
    <Screen dark>
      <StatusBar style="light" />
      <View style={{ flex: 1, justifyContent: 'center', gap: 18 }}>
        <Mark size={84} />
        <Text style={{ color: colors.yellow, fontWeight: '800', letterSpacing: 4, fontSize: 14 }}>PESARA</Text>
        <Title light>Finance for your duka, without interest.</Title>
        <Body light>Stock, equipment and emergency help at one fixed price, agreed before you say yes. Pay back with M-Pesa.</Body>
      </View>
      <Button label="Get started" variant="accent" onPress={() => router.push('/sign-in')} />
      <Text style={{ color: 'rgba(255,255,255,0.6)', textAlign: 'center', fontSize: 13, marginTop: 4 }}>
        Already a member? Use the same button to sign in.
      </Text>
    </Screen>
  );
}
