import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import Storage from 'expo-sqlite/kv-store';

import {
  clampThreshold,
  DEFAULT_THRESHOLD,
  MAX_THRESHOLD,
  MAX_TRIES,
  MIN_THRESHOLD,
  ROUNDS,
} from '@/games/word/engine.ts';
import { MAX_PLAYERS } from '@/games/word/lan-game';
import { LANGS, langLabel, usePack, type Lang } from '@/games/word/load-vectors';
import { PackCard } from '@/games/word/pack-card';
import { useTheme } from '@/hooks/use-theme';
import { cleanName, MAX_NAME_LENGTH, usePlayerName } from '@/lib/profile';

const MIN_PLAYERS = 2;
const THRESHOLD_KEY = 'word.threshold';
type Mode = 'local' | 'host' | 'join';
const MODES: { code: Mode; label: string }[] = [
  { code: 'local', label: 'One phone' },
  { code: 'host', label: 'Host (Wi-Fi)' },
  { code: 'join', label: 'Join (Wi-Fi)' },
];

interface ChoiceProps<T extends string> {
  options: { code: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}

function Choice<T extends string>({ options, value, onChange }: ChoiceProps<T>) {
  const theme = useTheme();
  return (
    <View style={styles.rowGap}>
      {options.map((o) => (
        <Pressable
          key={o.code}
          accessibilityRole="radio"
          accessibilityState={{ selected: value === o.code }}
          onPress={() => onChange(o.code)}
          style={[styles.choice, { borderColor: value === o.code ? theme.accent : theme.backgroundSelected }]}>
          <ThemedText type="small">{o.label}</ThemedText>
        </Pressable>
      ))}
    </View>
  );
}

const Label = ({ text }: { text: string }) => (
  <ThemedText type="smallBold" themeColor="textSecondary" style={styles.section}>
    {text}
  </ThemedText>
);

export default function WordSetupScreen() {
  const [myName, setMyName] = usePlayerName();
  const [mode, setMode] = useState<Mode>('local');
  const [players, setPlayers] = useState<string[]>(() => (cleanName(myName) ? [cleanName(myName)] : []));
  const [draft, setDraft] = useState('');
  const [lang, setLang] = useState<Lang>('es');
  const pack = usePack(lang);
  const needPack = pack.installed ? '' : `Download ${langLabel(lang)} first`;
  // The target % is remembered on this device for the next game.
  const [threshold, setThresholdState] = useState(() =>
    clampThreshold(Number(Storage.getItemSync(THRESHOLD_KEY) ?? DEFAULT_THRESHOLD)),
  );
  const setThreshold = (n: number) => {
    const t = clampThreshold(n);
    setThresholdState(t);
    Storage.setItemSync(THRESHOLD_KEY, String(t));
  };

  const newName = cleanName(draft);
  const duplicate = players.some((p) => p.toLowerCase() === newName.toLowerCase());
  const canAdd = newName.length > 0 && !duplicate && players.length < MAX_PLAYERS;
  const add = () => {
    if (!canAdd) return;
    setPlayers([...players, newName]);
    setDraft('');
  };
  const name = cleanName(myName);

  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ThemedText themeColor="textSecondary">
          Pick a secret word and give one-word hints until one scores {threshold}% or more (max {MAX_TRIES} tries).
          Then everyone else gets one guess. Right guess: +1 each and the turn ends. Nobody right: you get +1 and
          give hints again — up to {ROUNDS} rounds per word.
        </ThemedText>

        <Label text="HOW TO PLAY" />
        <Choice options={MODES} value={mode} onChange={setMode} />

        {mode === 'local' ? (
          <>
            <Label text={`PLAYERS (${players.length})`} />
            {players.map((p, i) => (
              <ThemedView key={p} type="backgroundElement" style={styles.player}>
                <ThemedText>{`${i + 1}. ${p}`}</ThemedText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${p}`}
                  hitSlop={12}
                  onPress={() => setPlayers(players.filter((_, k) => k !== i))}>
                  <ThemedText themeColor="danger">Remove</ThemedText>
                </Pressable>
              </ThemedView>
            ))}
            <View style={styles.rowGap}>
              <Field
                style={styles.flex}
                value={draft}
                onChangeText={setDraft}
                onSubmitEditing={add}
                submitBehavior="submit"
                placeholder="Add player name"
                maxLength={MAX_NAME_LENGTH}
                autoCapitalize="words"
                returnKeyType="done"
              />
              <Button title="Add" onPress={add} disabled={!canAdd} />
            </View>
            {duplicate && <ThemedText themeColor="danger">That name is already playing.</ThemedText>}
          </>
        ) : (
          <>
            <Label text="YOUR NAME" />
            <Field
              value={myName}
              onChangeText={setMyName}
              placeholder="Enter your name"
              maxLength={MAX_NAME_LENGTH}
              autoCapitalize="words"
            />
            <ThemedText type="small" themeColor="textSecondary">
              Everyone must be on the same Wi-Fi (or the host’s phone hotspot).
            </ThemedText>
          </>
        )}

        {mode !== 'join' && (
          <>
            <Label text="LANGUAGE" />
            <Choice options={LANGS} value={lang} onChange={setLang} />
            <PackCard lang={lang} pack={pack} />
            <Label text="TARGET PROXIMITY" />
            <View style={styles.rowGap}>
              <Button
                title="−"
                variant="secondary"
                disabled={threshold <= MIN_THRESHOLD}
                onPress={() => setThreshold(threshold - 1)}
              />
              <ThemedText type="subtitle" style={styles.target}>
                {threshold}%
              </ThemedText>
              <Button
                title="+"
                variant="secondary"
                disabled={threshold >= MAX_THRESHOLD}
                onPress={() => setThreshold(threshold + 1)}
              />
            </View>
            <ThemedText type="small" themeColor="textSecondary">
              A hint must reach this to start the guessing. Lower it if it’s too hard.
            </ThemedText>
          </>
        )}

        <View style={styles.section}>
          {mode === 'local' && (
            <Button
              title={
                players.length < MIN_PLAYERS ? `Add at least ${MIN_PLAYERS} players` : needPack || 'Start game'
              }
              disabled={players.length < MIN_PLAYERS || !!needPack}
              onPress={() =>
                router.push({
                  pathname: '/word/play',
                  params: { players: JSON.stringify(players), lang, threshold: String(threshold) },
                })
              }
            />
          )}
          {mode === 'host' && (
            <Button
              title={name ? needPack || 'Open room' : 'Enter your name first'}
              disabled={!name || !!needPack}
              onPress={() => router.push({ pathname: '/word/host', params: { name, lang, threshold: String(threshold) } })}
            />
          )}
          {mode === 'join' && (
            <Button
              title={name ? 'Find rooms' : 'Enter your name first'}
              disabled={!name}
              onPress={() => router.push({ pathname: '/word/join', params: { name } })}
            />
          )}
        </View>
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
  player: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  rowGap: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  flex: { flex: 1 },
  target: { flex: 1, textAlign: 'center' },
  choice: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.two,
    borderRadius: Spacing.three,
    borderWidth: 2,
  },
});
