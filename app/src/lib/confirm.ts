import { Alert, Platform } from 'react-native';

// Ask before an important step. React Native's Alert does nothing in a web browser, so on the web
// this uses the browser's own confirm box; in the app it shows the native dialog.
export function confirmAction(title: string, message: string, okLabel: string, onOk: () => void, cancelLabel = 'Cancel') {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`)) onOk();
    return;
  }
  Alert.alert(title, message, [{ text: cancelLabel, style: 'cancel' }, { text: okLabel, onPress: onOk }]);
}
