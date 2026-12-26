// Local-network transport: newline-delimited JSON over TCP. Game-agnostic.
// To go online later, replace this file with a hosted relay exposing the same Conn/startHost/connect shape.
import * as Network from 'expo-network';
import TcpSocket from 'react-native-tcp-socket';

export const PORT = 47321;
const MAX_BUFFER = 64 * 1024; // drop peers that send absurdly long lines
const CONNECT_TIMEOUT_MS = 4000;
const PROBE_TIMEOUT_MS = 500; // LAN round trips are a few ms; dead addresses just time out
// Android's react-native-tcp-socket runs connects AND listen() on a pool of 2 native threads,
// so more concurrent probes only queue up and starve a room this phone opens next.
const SCAN_CONCURRENCY = 2;

type Socket = ReturnType<typeof TcpSocket.createConnection>;

export interface Conn {
  send(msg: unknown): void;
  close(): void;
}

export interface ConnHandlers {
  onMessage(msg: unknown): void;
  onClose(): void;
}

function attach(socket: Socket, handlers: () => ConnHandlers | null): Conn {
  socket.setEncoding('utf8'); // decodes multi-byte characters split across packets
  let buffer = '';
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    handlers()?.onClose();
  };
  socket.on('data', (chunk) => {
    buffer += String(chunk);
    let nl = buffer.indexOf('\n');
    while (nl >= 0) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      let msg: unknown;
      try {
        msg = JSON.parse(line);
      } catch {
        msg = undefined; // malformed data from the network is dropped, not fatal
      }
      if (msg !== undefined) handlers()?.onMessage(msg);
      nl = buffer.indexOf('\n');
    }
    if (buffer.length > MAX_BUFFER) socket.destroy();
  });
  socket.on('error', () => socket.destroy());
  socket.on('close', close);
  return {
    send: (msg) => {
      if (!closed) socket.write(`${JSON.stringify(msg)}\n`);
    },
    close: () => {
      socket.end(); // flushes a last message (e.g. "room closed") before closing
      setTimeout(() => socket.destroy(), 1000); // in case the peer never answers
      close();
    },
  };
}

export interface Host {
  stop(): void;
}

/** Listens on the LAN. `onConnection` returns the handlers for each new peer. */
export function startHost(onConnection: (conn: Conn) => ConnHandlers): Promise<Host> {
  const conns = new Set<Conn>();
  return new Promise((resolve, reject) => {
    const server = TcpSocket.createServer((socket) => {
      let handlers: ConnHandlers | null = null;
      const conn = attach(socket, () => handlers);
      conns.add(conn);
      const h = onConnection(conn);
      handlers = {
        onMessage: h.onMessage,
        onClose: () => {
          conns.delete(conn);
          h.onClose();
        },
      };
    });
    server.on('error', (e) => reject(e instanceof Error ? e : new Error('Could not start the game server.')));
    server.listen({ port: PORT, host: '0.0.0.0' }, () =>
      resolve({
        stop: () => {
          conns.forEach((c) => c.close());
          server.close();
        },
      }),
    );
  });
}

export function connect(host: string, handlers: ConnHandlers, timeoutMs = CONNECT_TIMEOUT_MS): Promise<Conn> {
  return new Promise((resolve, reject) => {
    let connected = false;
    const fail = () => reject(new Error(`Could not reach a game at ${host}.`));
    // connectTimeout makes the native thread give up too; the JS timer below only covers the JS side.
    const socket = TcpSocket.createConnection({ host, port: PORT, connectTimeout: timeoutMs }, () => {
      connected = true;
      clearTimeout(timer);
      resolve(conn);
    });
    const conn = attach(socket, () => ({
      onMessage: handlers.onMessage,
      onClose: () => {
        clearTimeout(timer);
        if (connected) handlers.onClose();
        else fail();
      },
    }));
    const timer = setTimeout(() => {
      if (connected) return;
      socket.destroy();
      fail();
    }, timeoutMs);
  });
}

/** This phone's IPv4 address on the current network, or null when offline. */
export async function myIp(): Promise<string | null> {
  try {
    const ip = await Network.getIpAddressAsync();
    return /^\d+\.\d+\.\d+\.\d+$/.test(ip) && ip !== '0.0.0.0' ? ip : null;
  } catch {
    return null;
  }
}

/** Connects, sends `hello`, and resolves with the first reply (or null). */
function probe(ip: string, hello: unknown): Promise<unknown> {
  return new Promise((resolve) => {
    let done = false;
    let conn: Conn | null = null;
    const finish = (value: unknown) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      conn?.close();
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), PROBE_TIMEOUT_MS);
    connect(ip, { onMessage: finish, onClose: () => finish(null) }, PROBE_TIMEOUT_MS).then(
      (c) => {
        conn = c;
        if (done) c.close();
        else c.send(hello);
      },
      () => finish(null),
    );
  });
}

/**
 * Finds hosts on this phone's network by probing every address in its /24 subnet,
 * nearest addresses first (DHCP hands out neighbouring addresses), until `signal` aborts.
 * ponytail: assumes a /24 and takes up to ~1 min for a full sweep; manual IP entry covers the rest.
 * Upgrade path: mDNS/NSD discovery if this is too slow.
 */
export async function scan(
  hello: unknown,
  onFound: (ip: string, reply: unknown) => void,
  signal?: AbortSignal,
): Promise<void> {
  const ip = await myIp();
  if (!ip) throw new Error('Not connected to a Wi-Fi network or hotspot.');
  const prefix = ip.split('.').slice(0, 3).join('.');
  const mine = Number(ip.split('.')[3]);
  const targets = Array.from({ length: 254 }, (_, i) => i + 1)
    .filter((n) => n !== mine)
    .sort((a, b) => Math.abs(a - mine) - Math.abs(b - mine))
    .map((n) => `${prefix}.${n}`);
  for (let i = 0; i < targets.length && !signal?.aborted; i += SCAN_CONCURRENCY) {
    await Promise.all(
      targets.slice(i, i + SCAN_CONCURRENCY).map(async (t) => {
        const reply = await probe(t, hello);
        if (reply !== null) onFound(t, reply);
      }),
    );
  }
}
