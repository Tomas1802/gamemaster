// One-phone mode: everyone shares this device.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';

import { Message } from '@/components/ui';
import { newGame } from '@/games/word/engine.ts';
import { GameView } from '@/games/word/game-view';
import { loadVectors, parseLang } from '@/games/word/load-vectors';
import { applyInput, expectedActor, type Input } from '@/games/word/session.ts';
import type { Vectors } from '@/games/word/vectors.ts';

function parsePlayers(raw: unknown): string[] {
  try {
    const list: unknown = JSON.parse(String(raw));
    if (Array.isArray(list) && list.length >= 2 && list.every((p) => typeof p === 'string' && p.length > 0)) {
      return list;
    }
  } catch {
    // invalid params: handled below
  }
  return [];
}

export default function WordPlayScreen() {
  const params = useLocalSearchParams<{ players: string; lang: string; threshold: string }>();
  const names = useMemo(() => parsePlayers(params.players), [params.players]);
  const lang = parseLang(params.lang);
  const threshold = Number(params.threshold); // newGame clamps/validates it
  const [vectors, setVectors] = useState<Vectors | null>(null);
  const [loadError, setLoadError] = useState('');
  const [game, setGame] = useState(() => newGame(names, threshold));

  useEffect(() => {
    loadVectors(lang).then(setVectors, (e: unknown) =>
      setLoadError(e instanceof Error ? e.message : 'Could not load the word list.'),
    );
  }, [lang]);

  if (names.length === 0) return <Message text="Invalid game setup. Go back and add players." />;
  if (loadError) return <Message text={loadError} />;
  if (!vectors) return <Message text="Loading words…" loading />;

  const onInput = (input: Input) => {
    const res = applyInput(game, vectors, expectedActor(game), input, true);
    setGame(res.state);
    return res.error;
  };

  return (
    <GameView
      game={game}
      me={null}
      isHost
      onInput={onInput}
      onPlayAgain={() => setGame(newGame(names, threshold))}
      onExit={() => router.dismissAll()}
    />
  );
}
