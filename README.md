# GameMaster

Free party games for Android and iOS. No accounts: players just set a name, saved on the phone.

<p>
  <img src="docs/screenshots/setup.png" width="260" alt="Setting up a game with three players in Spanish" />
  <img src="docs/screenshots/hints.png" width="260" alt="Hints for a secret word, each with its closeness score" />
</p>

In the second picture the secret word is *playa* (beach): *coche* (car) scores 22%, *arena* (sand) 73%.

**Games**
- **Proximity** — the giver picks a secret word and gives one-word hints; an on-device AI scores each hint's closeness (0–100%). Once a hint reaches the target (default 95%, set in the game setup; max 10 tries), everyone else gets one guess. Right: +1 each, turn ends. Nobody right: giver +1 and another round on the same word (2 rounds max). Play on one phone, or on several phones over the same Wi-Fi (no internet or servers needed).

## Run / test

LAN play uses a native socket library, so **Expo Go won't work** — use a real build. Run `npm install` first.

**Android APK (local, needs Android Studio):**
```bash
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
# APK: android/app/build/outputs/apk/release/app-release.apk
```
**Android APK (cloud, free Expo account, no Android Studio):**
```bash
npx eas-cli@latest build --profile preview --platform android
```
**iOS:** `npx eas-cli@latest build --profile preview --platform ios` (needs a paid Apple Developer account to install on iPhones) or `npx expo run:ios` on a Mac.

Install the APK on 2+ phones on the same Wi-Fi (or the host's hotspot): one taps **Host (Wi-Fi)**, the others **Join (Wi-Fi)**.

## Checks
```bash
npm run check   # game rules + scoring + LAN host/guests over real TCP (no phone needed)
npm run lint && npx tsc --noEmit
```

## Layout
- `src/app/` — screens (Expo Router)
- `src/games/word/engine.ts` — rules (pure reducer) · `session.ts` — input validation/permissions · `vectors.ts` — similarity scoring
- `src/games/word/lan-room.ts` — LAN host/guest protocol · `src/lib/lan.ts` — TCP transport + room discovery. To go online later, swap `lan.ts` for a hosted relay with the same API. A dropped player rejoins by name with no password, so play on a Wi-Fi you trust.
- Language packs (word data) are **not bundled**: the app downloads one per language on first use (**Language packs** on the home screen, or the game setup). Only the phone that scores (one-phone mode / LAN host) needs one.
  - Build: `npm run vectors` → `packs/<lang>.json` + `.bin` (fastText cc.300, PCA 300→150 dims, int8; Spanish has 500k words in 81 MB, English 351k in 57 MB) and `src/games/word/pack-manifest.json`.
  - Publish: upload the `packs/` files as assets of GitHub release `v<version>` (URL in `src/games/word/load-vectors.ts`). Bump `PACK_VERSION` in the build script when the data changes.
  - `npm run check` needs `packs/es.*` built locally.

## Credits
Word vectors: [fastText Common Crawl vectors](https://fasttext.cc/docs/en/crawl-vectors.html), Facebook AI Research, CC BY-SA 3.0.

## License

[MIT](LICENSE). Started from the Expo template, also MIT.
