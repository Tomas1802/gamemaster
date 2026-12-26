import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { MAX_NAME_LENGTH, usePlayerName } from '@/lib/profile';

// ponytail: one game for now; turn into a data list when the second game lands.
export default function HomeScreen() {
  const [name, setName] = usePlayerName();

  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ThemedText type="smallBold" themeColor="textSecondary">
          YOUR NAME
        </ThemedText>
        <Field
          value={name}
          onChangeText={setName}
          placeholder="Enter your name"
          maxLength={MAX_NAME_LENGTH}
          autoCapitalize="words"
        />

        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.section}>
          GAMES
        </ThemedText>
        <Pressable accessibilityRole="button" onPress={() => router.push('/word')}>
          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="subtitle">Proximity</ThemedText>
            <ThemedText themeColor="textSecondary">
              Give one-word hints until an AI rates one close enough to your secret word, then the others
              get one guess.
            </ThemedText>
            <ThemedText type="small" themeColor="accent">
              Words · 2–10 players · one phone or Wi-Fi
            </ThemedText>
          </ThemedView>
        </Pressable>

        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.section}>
          SETTINGS
        </ThemedText>
        <Pressable accessibilityRole="button" onPress={() => router.push('/packs')}>
          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="smallBold">Language packs</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Downloaded word data, model and word counts
            </ThemedText>
          </ThemedView>
        </Pressable>

        <ThemedText type="small" themeColor="textSecondary" style={styles.credits}>
          Word similarity uses fastText vectors by Facebook AI Research (CC BY-SA 3.0).
        </ThemedText>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: Spacing.four,
    gap: Spacing.two,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  section: { marginTop: Spacing.four },
  card: { padding: Spacing.four, borderRadius: Spacing.four, gap: Spacing.two },
  credits: { marginTop: Spacing.five, textAlign: 'center' },
});
