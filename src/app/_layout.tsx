import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { useColorScheme } from 'react-native';

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack>
        <Stack.Screen name="index" options={{ title: 'GameMaster' }} />
        <Stack.Screen name="packs" options={{ title: 'Language packs' }} />
        <Stack.Screen name="word/index" options={{ title: 'Proximity' }} />
        <Stack.Screen name="word/play" options={{ title: 'Proximity', gestureEnabled: false }} />
        <Stack.Screen name="word/host" options={{ title: 'Your room', gestureEnabled: false }} />
        <Stack.Screen name="word/join" options={{ title: 'Join a room', gestureEnabled: false }} />
      </Stack>
    </ThemeProvider>
  );
}
