import { router } from 'expo-router';
import { View } from 'react-native';

import { Body, Button, Mark, Screen, Title } from '@/components/ui';

export default function Welcome() {
  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
        <Mark size={72} />
        <Title>Karibu Pesara</Title>
        <Body muted>
          Run your chama and grow your duka. Fair terms, agreed upfront, guided by Shariah principles.
        </Body>
      </View>
      <Button label="Get started" onPress={() => router.push('/sign-in')} />
    </Screen>
  );
}
