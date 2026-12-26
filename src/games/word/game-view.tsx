// The word game screen, shared by one-phone mode, the LAN host and LAN guests.
import { useKeepAwake } from 'expo-keep-awake';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button, Field } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { MAX_TRIES, ROUNDS, triesThisRound, type Player, type RevealReason, type State } from './engine.ts';
import { expectedActor, isHiddenGuess, type Input } from './session.ts';

interface GameViewProps {
  game: State;
  /** This phone's player index, or null in one-phone mode (acts as whoever's turn it is). */
  me: number | null;
  isHost: boolean;
  /** Returns an error message to show, if the input was rejected right away. */
  onInput: (input: Input) => string | undefined | void;
  remoteError?: string;
  onPlayAgain?: () => void;
  onExit: () => void;
}

export function GameView({ game, me, isHost, onInput, remoteError, onPlayAgain, onExit }: GameViewProps) {
  useKeepAwake(); // a sleeping phone drops off the Wi-Fi game
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState({ key: '', text: '' });
  const local = me === null;
  const actor = me ?? expectedActor(game);
  const { players, giver, phase, hints, secret, guesses, round, threshold } = game;
  const tries = triesThisRound(game);
  // Notices belong to the moment they were shown; any phase change hides them.
  const phaseKey = `${giver}:${round}:${hints.length}:${phase.kind}`;
  const name = (i: number) => players[i]?.name ?? '?';
  const you = (i: number) => (i === me ? 'You' : name(i));

  const send = (input: Input, okNotice = '') => {
    const err = onInput(input) ?? '';
    setError(err);
    if (!err) {
      setText('');
      setNotice({ key: okNotice ? phaseKey : '', text: okNotice });
    }
  };
  const word = (kind: 'secret' | 'hint' | 'guess', okNotice?: string) => () => {
    if (text.trim()) send({ kind, word: text }, okNotice);
  };

  const skip = (label: string) =>
    isHost && !local ? <Button title={label} variant="secondary" onPress={() => send({ kind: 'skip' })} /> : null;
  const waiting = (msg: string) => <ThemedText themeColor="textSecondary">{msg}</ThemedText>;
  const tryLabel = `Round ${round} of ${ROUNDS} · try ${tries + 1} of ${MAX_TRIES}`;

  let body: React.ReactNode = null;
  switch (phase.kind) {
    case 'secret':
      body =
        actor === giver ? (
          <>
            <ThemedText type="subtitle">{local ? `${name(giver)}, pick` : 'Pick'} a secret word</ThemedText>
            {local && waiting('Everyone else: look away!')}
            <Field value={text} onChangeText={setText} placeholder="Secret word" secureTextEntry autoFocus />
            <Button title="Lock it in" onPress={word('secret')} />
          </>
        ) : (
          <>
            {waiting(`Waiting for ${name(giver)} to pick a secret word…`)}
            {skip(`Skip ${name(giver)}'s turn`)}
          </>
        );
      break;
    case 'hint':
      body = (
        <>
          {round > 1 && tries === 0 && (
            <ThemedText themeColor="accent">
              Nobody guessed it — {you(giver)} +1. Round {round}: more hints for the same word.
            </ThemedText>
          )}
          {actor === giver ? (
            <>
              <ThemedText type="subtitle">{local ? `${name(giver)}, give a hint` : 'Give a hint'}</ThemedText>
              {waiting(`${tryLabel}. Reach ${threshold}% to start the guessing.`)}
              {!local && <ThemedText themeColor="textSecondary">Your word: {secret}</ThemedText>}
              <Field value={text} onChangeText={setText} placeholder="One-word hint" autoFocus />
              <Button title="Give hint" onPress={word('hint')} />
            </>
          ) : (
            <>
              {waiting(`Waiting for ${name(giver)}'s hint… (${tryLabel})`)}
              {skip(`Skip ${name(giver)}'s turn`)}
            </>
          )}
        </>
      );
      break;
    case 'guess': {
      const last = hints[hints.length - 1];
      const why =
        last && last.score >= threshold
          ? `“${last.word}” reached ${last.score.toFixed(1)}%!`
          : `No hint reached ${threshold}% in ${MAX_TRIES} tries.`;
      const done = players.map((_, i) => i).filter((i) => i !== giver && !phase.pending.includes(i) && !players[i].left);
      const next = phase.pending.find((p) => p !== actor);
      const passNotice = local
        ? next === undefined
          ? 'Guesses saved.'
          : `Saved. Pass the phone to ${name(next)}.`
        : 'Guess sent. Waiting for the others…';
      const mine = guesses.find((g) => g.player === me && g.round === round);
      body = (
        <>
          <ThemedText themeColor="accent">{why} One guess each.</ThemedText>
          {phase.pending.includes(actor) ? (
            <>
              <ThemedText type="subtitle">{local ? `${name(actor)}, your guess` : 'Your guess'}</ThemedText>
              {waiting(local ? 'Type it privately — you only get one try.' : 'You only get one try.')}
              <Field value={text} onChangeText={setText} placeholder="Your guess" secureTextEntry={local} autoFocus />
              <Button title="Submit guess" onPress={word('guess', passNotice)} />
            </>
          ) : (
            <>
              {mine && <ThemedText>Your guess: {mine.word}</ThemedText>}
              {waiting(`Waiting for guesses from ${phase.pending.map(name).join(', ')}…`)}
              {skip('Skip remaining guesses')}
            </>
          )}
          {done.length > 0 && waiting(`Already guessed: ${done.map(you).join(', ')}`)}
        </>
      );
      break;
    }
    case 'reveal': {
      const winners = guesses.filter((g) => g.round === round && g.correct).map((g) => you(g.player));
      body = (
        <>
          <ThemedText type="subtitle">{secret ? `The word was “${secret}”` : 'Turn skipped'}</ThemedText>
          <ThemedText>{revealText(phase.reason, winners, you(giver))}</ThemedText>
          <Scores players={players} me={me} />
          {isHost ? (
            <Button
              title={nextGiverName(game) ? `Next: ${nextGiverName(game)} picks` : 'See final scores'}
              onPress={() => send({ kind: 'next' })}
            />
          ) : (
            waiting('Waiting for the host to continue…')
          )}
        </>
      );
      break;
    }
    case 'over':
      body = (
        <>
          <ThemedText type="subtitle">Final scores</ThemedText>
          <Scores players={players} me={me} />
          {onPlayAgain && <Button title="Play again" onPress={onPlayAgain} />}
          <Button title="Exit" variant="secondary" onPress={onExit} />
        </>
      );
      break;
  }

  const shownError = error || remoteError;
  const shownGuesses = guesses.filter((g) => !isHiddenGuess(game, g));
  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ThemedText type="small" themeColor="textSecondary">
          {me !== null ? `Playing as ${name(me)} · ` : ''}
          {name(giver)} is giving hints · target {threshold}%
        </ThemedText>
        {notice.text && notice.key === phaseKey ? <ThemedText themeColor="accent">{notice.text}</ThemedText> : null}
        {body}
        {shownError ? <ThemedText themeColor="danger">{shownError}</ThemedText> : null}
        {phase.kind !== 'over' &&
          Array.from({ length: round }, (_, k) => k + 1).map((r) => (
            <RoundLog
              key={r}
              title={round > 1 ? `ROUND ${r}` : ''}
              hints={hints.filter((h) => h.round === r)}
              guesses={shownGuesses.filter((g) => g.round === r).map((g) => ({ who: you(g.player), word: g.word }))}
              threshold={threshold}
            />
          ))}
      </ScrollView>
    </ThemedView>
  );
}

function nextGiverName(s: State): string | null {
  for (let i = s.giver + 1; i < s.players.length; i++) if (!s.players[i].left) return s.players[i].name;
  return null;
}

function revealText(reason: RevealReason, winners: string[], giver: string): string {
  if (reason === 'guessed') return `Guessed by ${winners.join(', ')} — +1 each.`;
  if (reason === 'notGuessed') return `Nobody guessed it in ${ROUNDS} rounds — ${giver} got +1 per round.`;
  return 'The turn was skipped.';
}

interface RoundLogProps {
  title: string;
  hints: State['hints'];
  guesses: { who: string; word: string }[];
  threshold: number;
}

function RoundLog({ title, hints, guesses, threshold }: RoundLogProps) {
  const theme = useTheme();
  if (hints.length === 0 && guesses.length === 0) return null;
  return (
    <View style={styles.list}>
      <ThemedText type="smallBold" themeColor="textSecondary">
        {title ? `${title} · ` : ''}HINTS
      </ThemedText>
      {hints.map((h) => (
        <ThemedView key={h.word} type="backgroundElement" style={styles.row}>
          <View
            style={[
              styles.bar,
              { width: `${h.score}%`, backgroundColor: theme.accent, opacity: h.score >= threshold ? 0.7 : 0.3 },
            ]}
          />
          <ThemedText style={styles.flex}>{h.word}</ThemedText>
          <ThemedText type="smallBold">{h.score.toFixed(1)}%</ThemedText>
        </ThemedView>
      ))}
      {guesses.length > 0 && (
        <>
          <ThemedText type="smallBold" themeColor="textSecondary">
            GUESSES
          </ThemedText>
          {guesses.map((g) => (
            <ThemedView key={g.who} type="backgroundElement" style={styles.row}>
              <ThemedText style={styles.flex}>{g.who}</ThemedText>
              <ThemedText>{g.word}</ThemedText>
            </ThemedView>
          ))}
        </>
      )}
    </View>
  );
}

function Scores({ players, me }: { players: Player[]; me: number | null }) {
  const ranked = players.map((p, i) => ({ ...p, i })).sort((a, b) => b.score - a.score);
  return (
    <View style={styles.list}>
      {ranked.map((p) => (
        <ThemedView key={p.i} type={p.i === me ? 'backgroundSelected' : 'backgroundElement'} style={styles.row}>
          <ThemedText style={styles.flex} themeColor={p.left ? 'textSecondary' : 'text'}>
            {p.name}
            {p.left ? ' (left)' : ''}
          </ThemedText>
          <ThemedText type="smallBold">{p.score} pts</ThemedText>
        </ThemedView>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: Spacing.four,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  list: { gap: Spacing.two, marginTop: Spacing.three },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.three,
    borderRadius: Spacing.three,
    overflow: 'hidden',
  },
  bar: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  flex: { flex: 1 },
});
