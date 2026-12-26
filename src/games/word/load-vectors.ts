// Language packs: downloaded once per language, then used offline.
// Only the phone that scores (one-phone mode or the LAN host) needs a pack; LAN guests don't.
import { Directory, File, Paths } from 'expo-file-system';
import { useCallback, useState } from 'react';

import manifest from './pack-manifest.json';
import { makeVectors, type Vectors } from './vectors.ts';

export type Lang = 'en' | 'es';

export const LANGS: { code: Lang; label: string }[] = [
  { code: 'es', label: 'Español' },
  { code: 'en', label: 'English' },
];

export const parseLang = (raw: unknown): Lang => (raw === 'en' ? 'en' : 'es');
export const langLabel = (lang: Lang): string => LANGS.find((l) => l.code === lang)?.label ?? lang;

/** Built by scripts/build-vectors.mjs and uploaded as GitHub release assets. */
export const PACK_MODEL = manifest.model;
export const PACK_VERSION = manifest.version;
const PACK_BASE_URL = `https://github.com/Tomas1802/gamemaster-packs/releases/download/v${PACK_VERSION}`;
export const packInfo = (lang: Lang): { words: number; bytes: number } => manifest.langs[lang];

const packDir = () => new Directory(Paths.document, 'packs');
// The version is in the file name, so a new pack version simply shows as "not downloaded".
const packFiles = (lang: Lang) => {
  const base = `${lang}-v${PACK_VERSION}`;
  return { json: new File(packDir(), `${base}.json`), bin: new File(packDir(), `${base}.bin`) };
};

export function isPackInstalled(lang: Lang): boolean {
  const { json, bin } = packFiles(lang);
  return json.exists && bin.exists;
}

/** Bytes this language uses on the phone (any version), 0 if none. */
export function packBytesOnDisk(lang: Lang): number {
  const dir = packDir();
  if (!dir.exists) return 0;
  return dir
    .list()
    .filter((f): f is File => f instanceof File && f.name.startsWith(`${lang}-`))
    .reduce((sum, f) => sum + f.size, 0);
}

/** Deletes this language's files (all versions, partial downloads too) except the names in `keep`. */
function removeFiles(lang: Lang, keep: string[] = []): void {
  const dir = packDir();
  if (!dir.exists) return;
  dir
    .list()
    .forEach((f) => f instanceof File && f.name.startsWith(`${lang}-`) && !keep.includes(f.name) && f.delete());
}

export function deletePack(lang: Lang): void {
  cache.delete(lang);
  removeFiles(lang);
}

type PackMeta = { words: string[]; dims: number; rankWords: number };

function parseMeta(text: string): PackMeta {
  const m: unknown = JSON.parse(text);
  if (
    typeof m !== 'object' ||
    m === null ||
    !Array.isArray((m as PackMeta).words) ||
    typeof (m as PackMeta).dims !== 'number' ||
    typeof (m as PackMeta).rankWords !== 'number'
  ) {
    throw new Error('The language pack is damaged. Delete it and download it again.');
  }
  return m as PackMeta;
}

/** Downloads a pack to temporary files and only then moves them in place, so a failed download leaves nothing half-done. */
async function download(lang: Lang, onProgress: (fraction: number) => void): Promise<void> {
  const dir = packDir();
  dir.create({ intermediates: true, idempotent: true });
  const { json, bin } = packFiles(lang);
  const binPart = new File(dir, `${bin.name}.part`);
  const jsonPart = new File(dir, `${json.name}.part`);
  removeFiles(lang, [bin.name, json.name]); // leftovers from an interrupted download
  const expected = packInfo(lang).bytes;

  const task = File.createDownloadTask(`${PACK_BASE_URL}/${lang}.bin`, binPart, {
    onProgress: ({ bytesWritten, totalBytes }) => onProgress(bytesWritten / (totalBytes > 0 ? totalBytes : expected)),
  });
  if (!(await task.downloadAsync())) throw new Error('Download cancelled.');
  await File.downloadFileAsync(`${PACK_BASE_URL}/${lang}.json`, jsonPart);

  // Catches error pages saved instead of the real files.
  const meta = parseMeta(await jsonPart.text());
  if (binPart.size !== meta.words.length * meta.dims) {
    [binPart, jsonPart].forEach((f) => f.exists && f.delete());
    throw new Error('The download was incomplete. Please try again.');
  }
  [bin, json].forEach((f) => f.exists && f.delete());
  await binPart.move(bin);
  await jsonPart.move(json);
  cache.delete(lang);
  removeFiles(lang, [bin.name, json.name]); // older versions
}

const cache = new Map<Lang, Promise<Vectors>>();

async function load(lang: Lang): Promise<Vectors> {
  const { json, bin } = packFiles(lang);
  if (!json.exists || !bin.exists) throw new Error(`Download the ${langLabel(lang)} language pack first.`);
  const meta = parseMeta(await json.text());
  const bytes = await bin.bytes();
  return makeVectors(meta.words, new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), meta.dims, meta.rankWords);
}

export function loadVectors(lang: Lang): Promise<Vectors> {
  let p = cache.get(lang);
  if (!p) {
    p = load(lang);
    p.catch(() => cache.delete(lang)); // allow retry after a failure
    cache.set(lang, p);
  }
  return p;
}

/** Pack status for a screen, with download/delete actions. */
export function usePack(lang: Lang) {
  const [, refresh] = useState(0);
  const [progress, setProgress] = useState<{ lang: Lang; fraction: number } | null>(null);
  const [error, setError] = useState<{ lang: Lang; msg: string } | null>(null);
  const busy = progress?.lang === lang;

  const start = useCallback(() => {
    setError(null);
    setProgress({ lang, fraction: 0 });
    download(lang, (fraction) => setProgress({ lang, fraction }))
      .catch((e: unknown) =>
        setError({ lang, msg: e instanceof Error ? e.message : 'Download failed. Check your internet and try again.' }),
      )
      .finally(() => {
        setProgress(null);
        refresh((n) => n + 1);
      });
  }, [lang]);

  const remove = useCallback(() => {
    deletePack(lang);
    refresh((n) => n + 1);
  }, [lang]);

  return {
    installed: isPackInstalled(lang),
    progress: busy ? progress.fraction : null,
    error: error?.lang === lang ? error.msg : '',
    info: packInfo(lang),
    download: start,
    remove,
  };
}
