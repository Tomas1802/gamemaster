// LAN guest: find a room on this network, then play on this phone.
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button, Field, Message } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { GameView } from '@/games/word/game-view';
import { parseHostInfo, PROBE, useWordGuest, type HostInfo } from '@/games/word/lan-game';
import { LANGS } from '@/games/word/load-vectors';
import { scan } from '@/lib/lan';
import { cleanName } from '@/lib/profile';

const IP_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const isIp = (s: string) => IP_RE.test(s) && s.split('.').every((n) => Number(n) <= 255);

export default function WordJoinScreen() {
  const params = useLocalSearchParams<{ name: string }>();
  const name = cleanName(String(params.name ?? '')) || 'Guest';
  const [ip, setIp] = useState<string | null>(null);
  return ip ? (
    <GuestGame ip={ip} name={name} onLeave={() => setIp(null)} />
  ) : (
    <RoomFinder onPick={setIp} />
  );
}

function RoomFinder({ onPick }: { onPick: (ip: string) => void }) {
  const [rooms, setRooms] = useState<{ ip: string; info: HostInfo }[]>([]);
  const [scanning, setScanning] = useState(true);
  const [error, setError] = useState('');
  const [manual, setManual] = useState('');

  const abortRef = useRef<AbortController | null>(null);

  // Scans must stop when leaving this screen: they hog the native socket threads (see lan.ts).
  const runScan = useCallback(() => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    scan(
      PROBE,
      (ip, reply) => {
        const info = parseHostInfo(reply);
        if (info && !ctrl.signal.aborted) setRooms((r) => [...r.filter((x) => x.ip !== ip), { ip, info }]);
      },
      ctrl.signal,
    )
      .catch((e: unknown) => !ctrl.signal.aborted && setError(e instanceof Error ? e.message : 'Search failed.'))
      .finally(() => !ctrl.signal.aborted && setScanning(false));
  }, []);

  useEffect(() => {
    runScan();
    return () => abortRef.current?.abort();
  }, [runScan]);

  const search = () => {
    setRooms([]);
    setError('');
    setScanning(true);
    runScan();
  };

  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ThemedText type="subtitle">Rooms nearby</ThemedText>
        {rooms.map(({ ip, info }) => (
          <Pressable key={ip} accessibilityRole="button" onPress={() => onPick(ip)}>
            <ThemedView type="backgroundElement" style={styles.card}>
              <ThemedText type="smallBold">{info.host}’s room</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {info.players} player{info.players === 1 ? '' : 's'} ·{' '}
                {LANGS.find((l) => l.code === info.lang)?.label} · {info.started ? 'playing — tap to rejoin (same name)' : 'tap to join'}
              </ThemedText>
            </ThemedView>
          </Pressable>
        ))}
        {scanning ? (
          <View style={styles.rowGap}>
            <ActivityIndicator />
            <ThemedText themeColor="textSecondary">Searching this network…</ThemedText>
          </View>
        ) : (
          <>
            {rooms.length === 0 && !error && (
              <ThemedText themeColor="textSecondary">No rooms found. Is the host on the same Wi-Fi?</ThemedText>
            )}
            <Button title="Search again" variant="secondary" onPress={search} />
          </>
        )}
        {error ? <ThemedText themeColor="danger">{error}</ThemedText> : null}

        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.section}>
          OR TYPE THE HOST’S ADDRESS
        </ThemedText>
        <View style={styles.rowGap}>
          <Field
            style={styles.flex}
            value={manual}
            onChangeText={setManual}
            placeholder="192.168.1.20"
            keyboardType="decimal-pad"
          />
          <Button title="Join" disabled={!isIp(manual.trim())} onPress={() => onPick(manual.trim())} />
        </View>
      </ScrollView>
    </ThemedView>
  );
}

function GuestGame({ ip, name, onLeave }: { ip: string; name: string; onLeave: () => void }) {
  const { state, error, input } = useWordGuest(ip, name);

  if (state.status === 'connecting') return <Message text={`Connecting to ${ip}…`} loading />;
  if (state.status === 'reconnecting') {
    return (
      <Message text="Connection lost. Reconnecting… Your spot in the game is kept." loading>
        <Button title="Leave the game" variant="secondary" onPress={() => router.dismissAll()} />
      </Message>
    );
  }
  if (state.status === 'closed') {
    return (
      <Message text={state.reason}>
        <Button title="Find another room" onPress={onLeave} />
        <Button title="Home" variant="secondary" onPress={() => router.dismissAll()} />
      </Message>
    );
  }
  if (state.status === 'playing') {
    return (
      <GameView
        game={state.game}
        me={state.you}
        isHost={false}
        onInput={input}
        remoteError={error}
        onExit={() => router.dismissAll()}
      />
    );
  }
  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <ThemedText type="subtitle">You’re in!</ThemedText>
        <ThemedText themeColor="textSecondary">
          Waiting for {state.players[0]} to start · {LANGS.find((l) => l.code === state.lang)?.label}
        </ThemedText>
        {state.players.map((p, i) => (
          <ThemedView key={p} type={i === state.you ? 'backgroundSelected' : 'backgroundElement'} style={styles.card}>
            <ThemedText>
              {p}
              {i === 0 ? ' (host)' : i === state.you ? ' (you)' : ''}
            </ThemedText>
          </ThemedView>
        ))}
        <ActivityIndicator style={styles.section} />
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
  rowGap: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  flex: { flex: 1 },
});
