// React hooks around the LAN room (lan-room.ts holds the logic).
import { useEffect, useRef, useState } from 'react';

import { myIp } from '@/lib/lan';

import { loadVectors, type Lang } from './load-vectors';
import { joinRoom, openRoom, type GuestHandle, type GuestState, type RoomHandle, type RoomView } from './lan-room.ts';
import type { Input } from './session.ts';

export { MAX_PLAYERS, parseHostInfo, PROBE, type HostInfo } from './lan-room.ts';

export function useWordHost(hostName: string, lang: Lang) {
  const [view, setView] = useState<RoomView>({ players: [hostName], game: null });
  const [ready, setReady] = useState(false);
  const [ip, setIp] = useState<string | null>(null);
  const [error, setError] = useState('');
  const roomRef = useRef<RoomHandle | null>(null);

  useEffect(() => {
    let cancelled = false;
    myIp().then((a) => !cancelled && setIp(a));
    loadVectors(lang)
      .then((v) => openRoom(hostName, lang, v, (next) => !cancelled && setView(next)))
      .then(
        (room) => {
          if (cancelled) return room.stop();
          roomRef.current = room;
          setReady(true);
        },
        (e: unknown) => !cancelled && setError(e instanceof Error ? e.message : 'Could not open the room.'),
      );
    return () => {
      cancelled = true;
      roomRef.current?.stop();
      roomRef.current = null;
    };
  }, [hostName, lang]);

  return {
    ip,
    ready,
    error,
    players: view.players,
    game: view.game,
    start: (threshold: number) => roomRef.current?.start(threshold),
    input: (i: Input) => roomRef.current?.input(i),
    backToLobby: () => roomRef.current?.backToLobby(),
  };
}

export function useWordGuest(ip: string, name: string) {
  const [state, setState] = useState<GuestState>({ status: 'connecting' });
  const [error, setError] = useState('');
  const guestRef = useRef<GuestHandle | null>(null);

  useEffect(() => {
    const guest = joinRoom(
      ip,
      name,
      (s) => {
        if (s.status === 'playing') setError('');
        setState(s);
      },
      setError,
    );
    guestRef.current = guest;
    return () => guest.leave();
  }, [ip, name]);

  const input = (i: Input) => {
    setError('');
    guestRef.current?.input(i);
  };

  return { state, error, input };
}
