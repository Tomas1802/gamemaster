// LAN multiplayer for the word game, without React. The host phone runs the rules;
// guests send input and render the view the host sends them (secret word redacted).
import { connect, startHost, type Conn, type ConnHandlers } from '../../lib/lan.ts';
import { cleanName } from '../../lib/profile.ts';

import { newGame, reduce, type State } from './engine.ts';
import type { Lang } from './load-vectors';
import { applyInput, parseInput, viewFor, type Input } from './session.ts';
import type { Vectors } from './vectors.ts';

export const MAX_PLAYERS = 10;
const GAME_ID = 'proximity';

// ---- Messages -------------------------------------------------------------

// 'leave' = the player chose to exit. A dropped connection is NOT a leave: the seat waits for a rejoin.
type ClientMsg = { t: 'probe' } | { t: 'join'; name: string } | { t: 'input'; input: Input } | { t: 'leave' };

export type HostInfo = { game: string; host: string; players: number; started: boolean; lang: Lang };

type HostMsg =
  | ({ t: 'info' } & HostInfo)
  | { t: 'lobby'; you: number; players: string[]; lang: Lang }
  | { t: 'state'; you: number; state: State }
  | { t: 'error'; msg: string; fatal?: boolean };

export const PROBE: ClientMsg = { t: 'probe' };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
const isLang = (x: unknown): x is Lang => x === 'en' || x === 'es';
const isStrArr = (x: unknown): x is string[] => Array.isArray(x) && x.every((s) => typeof s === 'string');

function parseClientMsg(raw: unknown): ClientMsg | null {
  if (!isObj(raw)) return null;
  if (raw.t === 'probe') return { t: 'probe' };
  if (raw.t === 'leave') return { t: 'leave' };
  if (raw.t === 'join' && typeof raw.name === 'string') {
    const name = cleanName(raw.name);
    return name ? { t: 'join', name } : null;
  }
  if (raw.t === 'input') {
    const input = parseInput(raw.input);
    return input ? { t: 'input', input } : null;
  }
  return null;
}

// ponytail: shallow shape check — the host is a phone on your own Wi-Fi, not an arbitrary server.
function isState(x: unknown): x is State {
  return (
    isObj(x) &&
    Array.isArray(x.players) &&
    x.players.every((p) => isObj(p) && typeof p.name === 'string' && typeof p.score === 'number') &&
    typeof x.giver === 'number' &&
    typeof x.secret === 'string' &&
    Array.isArray(x.hints) &&
    Array.isArray(x.guesses) &&
    typeof x.threshold === 'number' &&
    typeof x.round === 'number' &&
    isObj(x.phase) &&
    typeof x.phase.kind === 'string'
  );
}

export function parseHostInfo(raw: unknown): HostInfo | null {
  if (!isObj(raw) || raw.t !== 'info' || raw.game !== GAME_ID) return null;
  if (typeof raw.host !== 'string' || typeof raw.players !== 'number' || !isLang(raw.lang)) return null;
  return { game: GAME_ID, host: raw.host, players: raw.players, started: raw.started === true, lang: raw.lang };
}

function parseHostMsg(raw: unknown): HostMsg | null {
  if (!isObj(raw)) return null;
  if (raw.t === 'lobby' && typeof raw.you === 'number' && isStrArr(raw.players) && isLang(raw.lang)) {
    return { t: 'lobby', you: raw.you, players: raw.players, lang: raw.lang };
  }
  if (raw.t === 'state' && typeof raw.you === 'number' && isState(raw.state)) {
    return { t: 'state', you: raw.you, state: raw.state };
  }
  if (raw.t === 'error' && typeof raw.msg === 'string') {
    return { t: 'error', msg: raw.msg, fatal: raw.fatal === true };
  }
  return null;
}

// ---- Host -----------------------------------------------------------------

type Seat = { name: string; conn: Conn | null }; // seat 0 is the host (no conn)
type Room = { seats: Seat[]; game: State | null };

/** What the host's own screen shows. */
export type RoomView = { players: string[]; game: State | null };

export interface RoomHandle {
  /** `threshold`: the % a hint must reach to start the guessing. */
  start(threshold?: number): void;
  /** Host's own input; returns an error message if rejected. */
  input(i: Input): string | undefined;
  /** Back to the lobby with everyone still connected, so new people can join too. */
  backToLobby(): void;
  stop(): void;
}

function uniqueName(name: string, seats: Seat[]): string {
  const taken = (n: string) => seats.some((s) => s.name.toLowerCase() === n.toLowerCase());
  let candidate = name;
  for (let k = 2; taken(candidate); k++) candidate = `${name} ${k}`;
  return candidate;
}

export async function openRoom(
  hostName: string,
  lang: Lang,
  vectors: Vectors,
  onChange: (view: RoomView) => void,
): Promise<RoomHandle> {
  let room: Room = { seats: [{ name: hostName, conn: null }], game: null };

  const commit = (next: Room) => {
    room = next;
    const players = next.seats.map((s) => s.name);
    next.seats.forEach((seat, you) => {
      seat.conn?.send(
        next.game ? { t: 'state', you, state: viewFor(next.game, you) } : { t: 'lobby', you, players, lang },
      );
    });
    onChange({ players, game: next.game ? viewFor(next.game, 0) : null });
  };

  const onConnection = (conn: Conn): ConnHandlers => {
    let seat: Seat | null = null;

    /** In the lobby the seat is freed. In a game, a chosen exit marks the player as left;
     *  a dropped connection keeps them in (the host can skip them) so they can rejoin. */
    const dropSeat = (leaving: boolean) => {
      const idx = seat ? room.seats.indexOf(seat) : -1;
      seat = null;
      if (idx < 0) return;
      if (!room.game) return commit({ ...room, seats: room.seats.filter((_, i) => i !== idx) });
      commit({
        seats: room.seats.map((s, i) => (i === idx ? { ...s, conn: null } : s)),
        game: leaving ? reduce(room.game, { type: 'leave', player: idx }) : room.game,
      });
    };

    return {
      onMessage(raw) {
        const msg = parseClientMsg(raw);
        if (!msg) return;
        if (msg.t === 'probe') {
          const info: HostMsg = { t: 'info', game: GAME_ID, host: hostName, players: room.seats.length, started: !!room.game, lang };
          conn.send(info);
        } else if (msg.t === 'join') {
          if (seat) return;
          const refuse = (why: string) => {
            conn.send({ t: 'error', msg: why, fatal: true } satisfies HostMsg);
            conn.close();
          };
          if (room.game) {
            // Rejoin: a player whose phone dropped (or whose app restarted) takes their seat back by name.
            // ponytail: anyone on the Wi-Fi could claim a name; fine among friends. Add a seat token if not.
            const game = room.game;
            const idx = room.seats.findIndex(
              (s, i) => i > 0 && s.name.toLowerCase() === msg.name.toLowerCase() && !game.players[i]?.left,
            );
            if (idx < 0) return refuse('That game already started.');
            const old = room.seats[idx];
            const fresh = { name: old.name, conn };
            seat = fresh;
            commit({ ...room, seats: room.seats.map((s, i) => (i === idx ? fresh : s)) });
            old.conn?.close(); // a half-open old connection; its onClose no longer finds its seat
            return;
          }
          if (room.seats.length >= MAX_PLAYERS) return refuse('That room is full.');
          seat = { name: uniqueName(msg.name, room.seats), conn };
          commit({ ...room, seats: [...room.seats, seat] });
        } else if (msg.t === 'leave') {
          dropSeat(true);
          conn.close();
        } else if (seat && room.game) {
          const res = applyInput(room.game, vectors, room.seats.indexOf(seat), msg.input, false);
          if (res.error) conn.send({ t: 'error', msg: res.error } satisfies HostMsg);
          else commit({ ...room, game: res.state });
        }
      },
      onClose: () => dropSeat(false),
    };
  };

  const host = await startHost(onConnection);
  onChange({ players: [hostName], game: null });

  return {
    start: (threshold) => commit({ ...room, game: newGame(room.seats.map((s) => s.name), threshold) }),
    input: (i) => {
      if (!room.game) return 'The game has not started.';
      const res = applyInput(room.game, vectors, 0, i, true);
      if (!res.error) commit({ ...room, game: res.state });
      return res.error;
    },
    backToLobby: () => commit({ seats: room.seats.filter((s, i) => i === 0 || s.conn), game: null }),
    stop: () => {
      // Tell guests it's over, so they don't try to reconnect.
      room.seats.forEach((s) => s.conn?.send({ t: 'error', msg: 'The host closed the room.', fatal: true } satisfies HostMsg));
      host.stop();
    },
  };
}

// ---- Guest ----------------------------------------------------------------

export type GuestState =
  | { status: 'connecting' }
  | { status: 'lobby'; you: number; players: string[]; lang: Lang }
  | { status: 'playing'; you: number; game: State }
  | { status: 'reconnecting' }
  | { status: 'closed'; reason: string };

const RETRY_MS = 2000;
const RECONNECT_FOR_MS = 60_000;

export interface GuestHandle {
  input(i: Input): void;
  leave(): void;
}

export function joinRoom(
  ip: string,
  name: string,
  onState: (s: GuestState) => void,
  onError: (msg: string) => void,
): GuestHandle {
  let conn: Conn | null = null;
  let closed = false;
  let myName = name; // the host may rename us ("Ben 2"); rejoin with that name
  let joined = false;
  let lostAt = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const close = (reason: string) => {
    if (closed) return;
    closed = true;
    clearTimeout(retry);
    onState({ status: 'closed', reason });
  };

  /** Once in a game, a dropped connection retries for a while instead of giving up. */
  const lost = (reason: string) => {
    conn = null;
    if (closed) return;
    if (!joined) return close(reason);
    lostAt ||= Date.now();
    if (Date.now() - lostAt > RECONNECT_FOR_MS) return close('Lost the connection to the host.');
    onState({ status: 'reconnecting' });
    retry = setTimeout(open, RETRY_MS);
  };

  function open() {
    connect(ip, {
      onMessage(raw) {
        const msg = parseHostMsg(raw);
        if (!msg || closed) return;
        if (msg.t === 'lobby' || msg.t === 'state') {
          joined = true;
          lostAt = 0;
        }
        if (msg.t === 'lobby') {
          myName = msg.players[msg.you] ?? myName;
          onState({ status: 'lobby', you: msg.you, players: msg.players, lang: msg.lang });
        } else if (msg.t === 'state') {
          myName = msg.state.players[msg.you]?.name ?? myName;
          onState({ status: 'playing', you: msg.you, game: msg.state });
        } else if (msg.t === 'error') {
          if (msg.fatal) close(msg.msg);
          else onError(msg.msg);
        }
      },
      onClose: () => lost('The host closed the room.'),
    }).then(
      (c) => {
        if (closed) return c.close();
        conn = c;
        c.send({ t: 'join', name: myName } satisfies ClientMsg);
      },
      (e: unknown) => lost(e instanceof Error ? e.message : 'Could not connect.'),
    );
  }
  open();

  return {
    input: (i) => conn?.send({ t: 'input', input: i } satisfies ClientMsg),
    leave: () => {
      if (closed) return;
      closed = true;
      clearTimeout(retry);
      conn?.send({ t: 'leave' } satisfies ClientMsg);
      conn?.close();
    },
  };
}
