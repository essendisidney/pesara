import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Text, View } from 'react-native';

import { Body, Button, Mark, Screen, Title } from '@/components/ui';

export default function Welcome() {
  return (
    <Screen dark>
      <StatusBar style="light" />
      <View style={{ flex: 1, justifyContent: 'center', gap: 18 }}>
        <Mark size={84} />
        <Text style={{ color: '#D2B27C', fontWeight: '600', letterSpacing: 5, fontSize: 13 }}>PESARA</Text>
        <Title light>Stock for your shop. Savings for your future. No interest.</Title>
        <Body light>Pesara buys the stock you need and sells it to you at a price fixed on day one. Pay weekly over M-Pesa.</Body>
      </View>
      <Button label="Get started" variant="accent" onPress={() => router.push('/sign-in')} />
      <Text style={{ color: 'rgba(255,255,255,0.6)', textAlign: 'center', fontSize: 13, marginTop: 4 }}>
        Already a member? Use the same button to sign in.
      </Text>
    </Screen>
  );
}
