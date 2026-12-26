// Node stand-ins for native modules, so LAN code can be tested on a PC (scripts/check-lan.mjs).
import net from 'node:net';

// react-native-tcp-socket mirrors Node's net API.
export default {
  createServer: (listener) => net.createServer(listener),
  createConnection: (options, cb) => net.createConnection(options, cb),
};

// expo-network
export const getIpAddressAsync = async () => '127.0.0.1';

// expo-sqlite/kv-store
const mem = new Map();
export const kvStore = { getItemSync: (k) => mem.get(k) ?? null, setItemSync: (k, v) => mem.set(k, v) };
