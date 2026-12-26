// End-to-end LAN check: a real host and guests talking over TCP on this PC.
// Run: node scripts/check-lan.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const shim = new URL('./shims/native.mjs', import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'react-native-tcp-socket' || specifier === 'expo-network') return { url: shim, shortCircuit: true };
    if (specifier === 'expo-sqlite/kv-store') return { url: `${shim}?kv`, shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === `${shim}?kv`) {
      return { format: 'module', source: `export { kvStore as default } from '${shim}';`, shortCircuit: true };
    }
    return next(url, context);
  },
});

const { openRoom, joinRoom, PROBE, parseHostInfo } = await import('../src/games/word/lan-room.ts');
const { scan, connect } = await import('../src/lib/lan.ts');
const { makeVectors } = await import('../src/games/word/vectors.ts');

const meta = JSON.parse(readFileSync('packs/es.json', 'utf8')); // built by: npm run vectors
const v = makeVectors(meta.words, new Int8Array(readFileSync('packs/es.bin')), meta.dims, meta.rankWords);

async function waitFor(what, cond, ms = 3000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

function guest(name) {
  const g = { state: { status: 'connecting' }, error: '' };
  g.handle = joinRoom('127.0.0.1', name, (s) => (g.state = s), (e) => (g.error = e));
  return g;
}

let hostView = null;
const room = await openRoom('Ana', 'es', v, (view) => (hostView = view));

try {
  // Discovery: the scan finds the room by probing the subnet.
  const found = [];
  await scan(PROBE, (ip, reply) => found.push(parseHostInfo(reply)));
  assert.ok(found.some((f) => f?.host === 'Ana' && f.lang === 'es' && !f.started), 'scan should find the room');

  // Lobby: duplicate names get a suffix.
  const ben = guest('Ben');
  const ben2 = guest('ben');
  await waitFor('3 players in lobby', () => hostView.players.length === 3);
  assert.deepEqual(hostView.players, ['Ana', 'Ben', 'ben 2']);
  await waitFor('guests see lobby', () => ben2.state.status === 'lobby' && ben2.state.players.length === 3);
  assert.equal(ben2.state.you, 2);
  // Dee joins with a raw connection so the check can drop it without a "leave" (like a phone losing Wi-Fi).
  const deeRaw = await connect('127.0.0.1', { onMessage() {}, onClose() {} });
  deeRaw.send({ t: 'join', name: 'Dee' });
  await waitFor('Dee in lobby', () => hostView.players.length === 4);

  // Game: host gives the first turn.
  room.start(90); // gato→perro scores above 90%: starts the guessing
  await waitFor('guests playing', () => ben.state.status === 'playing' && ben2.state.status === 'playing');
  assert.equal(ben.state.game.threshold, 90);
  assert.equal(room.input({ kind: 'secret', word: 'perro' }), undefined);
  await waitFor('hint phase', () => ben.state.game.phase.kind === 'hint');
  assert.equal(ben.state.game.secret, '', 'guests must not receive the secret');
  assert.equal(hostView.game.secret, 'perro');

  assert.equal(room.input({ kind: 'hint', word: 'gato' }), undefined);
  await waitFor('guess phase', () => ben.state.game.phase.kind === 'guess');
  assert.equal(ben.state.game.hints[0].word, 'gato');

  ben2.handle.input({ kind: 'hint', word: 'casa' }); // not their turn
  await waitFor('permission error', () => ben2.error !== '');
  assert.match(ben2.error, /Not your turn/);

  // Round 1: everyone wrong → Ana +1, round 2 on the same word.
  ben2.handle.input({ kind: 'guess', word: 'gato' });
  await waitFor('ben 2 guessed', () => ben.state.game.guesses.length === 1);
  assert.equal(ben.state.game.guesses[0].word, '', 'other guesses stay hidden until everyone guessed');
  ben.handle.input({ kind: 'guess', word: 'casa' });
  deeRaw.send({ t: 'input', input: { kind: 'guess', word: 'luna' } });
  await waitFor('round 2', () => ben.state.game.round === 2 && ben.state.game.phase.kind === 'hint');
  assert.deepEqual(hostView.game.players.map((p) => p.score), [1, 0, 0, 0]);
  assert.deepEqual(ben2.state.game.guesses.map((g) => g.word), ['gato', 'casa', 'luna']);

  // Dee's phone drops during round 2: Dee stays in the game (not "left") and rejoins by name.
  deeRaw.close();
  await waitFor('Dee offline', () => hostView.game && !hostView.game.players[3].left);
  assert.equal(room.input({ kind: 'hint', word: 'perros' }), undefined); // below 90%: keep hinting
  assert.equal(room.input({ kind: 'hint', word: 'cachorro' }), undefined); // above 90%
  await waitFor('round 2 guessing', () => hostView.game.phase.kind === 'guess');
  assert.deepEqual(hostView.game.phase.pending, [1, 2, 3], 'the offline player still gets a guess');
  const dee = guest('dee');
  await waitFor('Dee back', () => dee.state.status === 'playing');
  assert.equal(dee.state.you, 3);
  dee.handle.input({ kind: 'guess', word: 'perro' }); // right
  ben.handle.input({ kind: 'guess', word: 'lobo' });
  ben2.handle.input({ kind: 'guess', word: 'Perro' }); // right
  await waitFor('reveal', () => ben.state.game.phase.kind === 'reveal');
  assert.deepEqual(hostView.game.players.map((p) => p.score), [1, 0, 1, 1]);
  assert.equal(ben.state.game.secret, 'perro');

  // A new name can't join a started game.
  const late = guest('Cy');
  await waitFor('late joiner refused', () => late.state.status === 'closed');
  assert.match(late.state.reason, /already started/);

  // Choosing to leave marks the player as left; they are skipped.
  ben2.handle.leave();
  await waitFor('ben 2 marked left', () => hostView.game.players[2].left);
  ben.handle.input({ kind: 'next' }); // only the host may continue
  await waitFor('host-only error', () => ben.error !== '');
  assert.match(ben.error, /Only the host/);

  // Next turn goes to Ben, who picks his word on his own phone.
  assert.equal(room.input({ kind: 'next' }), undefined);
  await waitFor('ben gives', () => ben.state.game.giver === 1 && ben.state.game.phase.kind === 'secret');
  ben.handle.input({ kind: 'secret', word: 'playa' });
  await waitFor('ben hint phase', () => hostView.game.phase.kind === 'hint' && ben.state.game.phase.kind === 'hint');
  assert.equal(hostView.game.secret, '', 'host must not see a guest’s secret');
  assert.equal(ben.state.game.secret, 'playa');

  // Host closes the room: guests are told right away (no reconnect attempts).
  room.stop();
  await waitFor('guest sees close', () => ben.state.status === 'closed' && dee.state.status === 'closed');
  assert.match(ben.state.reason, /host closed/);
  console.log('LAN checks passed');
} finally {
  room.stop();
}
