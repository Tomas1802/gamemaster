// LAN host: this phone runs the room and plays as player 1.
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button, Message } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { clampThreshold } from '@/games/word/engine.ts';
import { GameView } from '@/games/word/game-view';
import { useWordHost } from '@/games/word/lan-game';
import { LANGS, parseLang } from '@/games/word/load-vectors';
import { cleanName } from '@/lib/profile';

const MIN_PLAYERS = 2;

export default function WordHostScreen() {
  const params = useLocalSearchParams<{ name: string; lang: string; threshold: string }>();
  const threshold = Number(params.threshold); // newGame clamps/validates it
  const name = cleanName(String(params.name ?? '')) || 'Host';
  const lang = parseLang(params.lang);
  const host = useWordHost(name, lang);

  if (host.error) {
    return (
      <Message text={host.error}>
        <Button title="Back" variant="secondary" onPress={() => router.back()} />
      </Message>
    );
  }

  if (host.game) {
    return (
      <GameView
        game={host.game}
        me={0}
        isHost
        onInput={host.input}
        onPlayAgain={host.backToLobby}
        onExit={() => router.dismissAll()}
      />
    );
  }

  const langLabel = LANGS.find((l) => l.code === lang)?.label;
  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <ThemedText type="subtitle">Room open</ThemedText>
        <ThemedText themeColor="textSecondary">
          Friends on the same Wi-Fi: open GameMaster → Proximity → Join (Wi-Fi). Your room appears automatically.
        </ThemedText>
        <ThemedView type="backgroundElement" style={styles.card}>
          <ThemedText type="small" themeColor="textSecondary">
            If it doesn’t show up, type this address:
          </ThemedText>
          <ThemedText type="subtitle">{host.ip ?? 'No Wi-Fi'}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Language: {langLabel} · Target: {clampThreshold(threshold)}%
          </ThemedText>
        </ThemedView>

        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.section}>
          PLAYERS ({host.players.length})
        </ThemedText>
        {host.players.map((p, i) => (
          <ThemedView key={p} type="backgroundElement" style={styles.card}>
            <ThemedText>
              {p}
              {i === 0 ? ' (you)' : ''}
            </ThemedText>
          </ThemedView>
        ))}

        <ThemedView style={styles.section}>
          <Button
            title={
              !host.ready
                ? 'Loading words…'
                : host.players.length < MIN_PLAYERS
                  ? 'Waiting for players…'
                  : `Start with ${host.players.length} players`
            }
            disabled={!host.ready || host.players.length < MIN_PLAYERS}
            onPress={() => host.start(threshold)}
          />
        </ThemedView>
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
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
});
