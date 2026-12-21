# Yappy Local Desktop Plan

**Goal:** Ship Yappy as a double-clickable local desktop app — macOS first, Windows next — with a native window and installers, no Node.js or terminal required at runtime.

**Architecture:** Tauri v2 shell + Rust backend + the existing React UI compiled to a static Next.js export. The webview talks to Rust through typed `invoke` commands; generated audio is served through Tauri's asset protocol. Data stays in `~/.yappy`.

**Status:** Phases 0–4.6 complete (spike, Rust core, TTS and voices, frontend bridge, desktop polish and macOS installer, first-run model bundle download and setup splash, public releases). Phase 5 (Windows) is next.

---

## Decisions

- **Tauri v2 + Rust backend, keep the React UI.** No full native/GPUI rewrite.
- **No Node runtime in the shipped app.** Next.js runs only at build time via `output: "export"`.
- **Data location stays `~/.yappy`** so existing voices, renders, previews, and logs keep working.
- **macOS first.** Windows packaging lands once the Windows speech engine binary is available.
- **Spike before port.** Do not port the full backend until the Phase 0 gates pass.
- **No localhost HTTP server** in the final app. Rust commands replace `app/api/*`.
- **UI stays as-is.** Drawer, advanced controls, waveform, flight animation, toasts, playback coordination are preserved.

## Current State

- `main` is clean and includes the home redesign, voice previews/caching, deletion, advanced controls (temperature + noise clamp with per-control reset), inline latest audio, header history drawer, flight animation, and favicons.
- Checks: `pnpm test` (35 tests), `pnpm lint`, `pnpm exec tsc --noEmit` all pass.
- Rust checks: `cargo test --manifest-path src-tauri/Cargo.toml` (65 tests) passes.
- Rust 1.100.1 with `aarch64-apple-darwin` installed.
- Node 24 and pnpm 12 are available for builds.

## Target Architecture

```text
React UI (Next static export, out/)
        │  invoke() / asset protocol
        ▼
Rust backend (src-tauri)
  ├── SQLite (rusqlite)          → ~/.yappy/yappy.sqlite
  ├── voice files / outputs      → ~/.yappy/...
  ├── speech engine process      → bundled per platform
  ├── preview cache              → ~/.yappy/previews
  ├── model cache                → ~/.yappy/models (HF_HUB_CACHE)
  ├── logging                    → ~/.yappy/logs/yappy.log
  └── asset protocol             → audio playback in the webview
```

## Data Layout (unchanged)

```text
~/.yappy/
  yappy.sqlite                  voices + generations
  voices/<id>/source.wav|mp3    uploaded reference audio
  voices/<id>/voice.safetensors reusable voice state
  outputs/<id>.wav              generated audio
  previews/<hash>.wav           cached voice previews
  models/                       model cache (downloaded bundle)
  logs/yappy.log                structured log
```

---

## Phase 0 — Spike (complete)

**Purpose:** Prove the architecture on the real app before porting the backend. Answer five questions that can invalidate the design.

**Branch:** `spike/tauri`.

### Gates

| # | Gate | Pass means |
|---|------|------------|
| 1 | Next static export | `pnpm build` emits `out/index.html` with `output: "export"` and no `app/api` routes |
| 2 | Audio via asset protocol | A real `~/.yappy/outputs/*.wav` loads, reports the correct duration, seeks to the middle, and pauses/resumes in the Tauri window |
| 3 | Native file dialog | Dialog opens, returns a path, and Rust reads name/size while rejecting >25 MB and non-audio files |
| 4 | Existing DB | `rusqlite` reads the current node:sqlite/WAL database and returns voices and generations |
| 5 | Packaged app | `pnpm tauri build` produces a launchable `.app` that lists data and plays audio |

Gate 2 is the only real technical risk. Everything else is mechanical.

### Tasks

- [x] **0.1 Prerequisites** — rustup + `aarch64-apple-darwin`, Tauri CLI/API/dialog dependencies.
- [x] **0.2 Static export** — set `output: "export"`, remove `cacheComponents`/`partialPrefetching`, delete `app/api/*`, verify `out/`.
- [x] **0.3 Tauri shell** — `src-tauri/` with window config, CSP, asset scope, resources, dev loop.
- [x] **0.4 Rust reads** — `paths.rs`, `db.rs`, presets, `list_voices`, `list_generations`; unit test with a temp DB.
- [x] **0.5 Frontend bridge** — typed invoke wrapper with browser fallback; `resolveAudioUrl`; mount calls switched.
- [x] **0.6 Audio gate** — automated in-app probe reports duration/seek/playback; if range/seek fails, build a `yappy-audio://` custom protocol with `Range` support.
- [x] **0.7 File dialog gate** — `@tauri-apps/plugin-dialog` picker → `probe_voice_file` in Rust. (Used Rust `rfd::AsyncFileDialog` command on macOS after the JS plugin panel failed to appear.)
- [x] **0.8 Webview checks** — clipboard copy, download link, preview playback; record findings and fallbacks.
- [x] **0.9 Package** — `pnpm tauri build`, launch the `.app`, verify list + audio.
- [x] **0.10 Decision memo** — write `docs/tauri-spike.md` with gate results and stop.

### Spike Files

```text
src-tauri/
  Cargo.toml
  build.rs
  tauri.conf.json
  capabilities/default.json
  icons/
  src/main.rs
  src/lib.rs
  src/paths.rs
  src/db.rs
  src/presets.rs
  src/commands.rs
app/components/studio/tauri-bridge.ts
app/components/studio/SpikeAudioProbe.tsx   (dev-only, removed or gated later)
next.config.ts                              (output export)
app/api/*                                   (removed)
```

### Fallbacks

- **Asset protocol fails to seek:** register a custom `yappy-audio://` URI scheme in Rust that streams with `Range` support.
- **Static export fights the app:** Tauri + bundled Node sidecar running `next start` on `127.0.0.1` (last resort).
- **Clipboard blocked:** `tauri-plugin-clipboard-manager`.
- **Download link navigates instead of saving:** native save dialog + Rust copy command.

### Exit Criteria

`docs/tauri-spike.md` records pass/fail for all five gates, measured audio behavior, and the chosen fallbacks. No backend features beyond list/read are ported during the spike.

---

## Phase 1 — Rust Core

- [x] SQLite schema/migrations with `rusqlite`, WAL, foreign keys.
- [x] Data paths and permissions (directory `0700`, DB `0600`).
- [x] Logging with rotation to `~/.yappy/logs/yappy.log`, matching current behavior.
- [x] Error type with `code` + `message` mapped to existing toast copy.
- [x] Preset voice list shared with the UI.
- [x] Commands: `list_voices`, `list_generations`.
- [x] Rust unit tests for paths, schema, ordering, and error mapping.

## Phase 2 — TTS and Voices

- [x] Resolve `POCKET_TTS_BIN` → dev `bin/` → bundled resources; handle `pocket-tts.exe`.
- [x] `add_voice`: copy source, run `export-voice`, store tensor, clean up on failure.
- [x] `preview_voice`: generate/cache in `previews/<sha256>.wav`; delete cache with the voice.
- [x] `generate`: spawn the speech engine with text, voice, temperature, noise clamp, timeout, tensor→source fallback, output validation.
- [x] `delete_generation`, `delete_voice` with path-traversal protection.
- [x] Asset scope restricted to `~/.yappy/outputs` and `~/.yappy/previews`.
- [x] Rust tests for command construction, fallback, cache keys, and deletion.

## Phase 3 — Frontend Bridge

- [x] Replace `requestJson`/`fetch` calls with typed `invoke` commands in `app/components/studio/tauri-bridge.ts`.
- [x] Replace audio URLs with `convertFileSrc` paths.
- [x] Replace the HTML file input with the native dialog; keep the Add Voice UI.
- [x] Remove `app/api/*` permanently and retire HTTP-only tests in favor of bridge mocks.
- [x] Keep drawer, advanced controls, playback coordination, toasts, and animation behavior unchanged.
- [x] Keep browser fallback only if a browser dev mode is still useful. (Removed: no local HTTP backend remains.)

## Phase 4 — Desktop Polish and macOS Installer

- [x] Window sizing/title/icon, menu, external links, CSP.
- [x] App icon set from a square 1024px source (`src-tauri/app-icon.png`).
- [x] `pnpm tauri build` → `.app` + `.dmg`.
- [x] Clean-user smoke test: first launch, generate, preview, save/copy, delete, quit/relaunch, logs (model cache reused from the existing Hugging Face cache).
- [x] Document unsigned-app Gatekeeper behavior (right-click → Open); signing/notarization optional for personal use.
- [x] Native save dialog + Rust copy for downloads; native clipboard command; dev-only spike panels removed.

## Phase 4.5 — First-Run Model Setup (complete)

- [x] Model readiness check for base weights, tokenizer, voice-cloning weights, and preset voices; legacy `~/.cache/huggingface/hub` model folders migrate into `~/.yappy/models`.
- [x] Pass `HF_HUB_CACHE` / `HUGGINGFACE_HUB_CACHE` to every speech engine child process so models live under `~/.yappy/models`.
- [x] Warm-up job runs preset generation plus voice export/verification; parses engine output for loading/preparing stages and watches cache size.
- [x] Tauri events (`model-progress`) plus `get_model_status`, `prepare_model`, `open_logs_folder` commands; model-dependent commands return `model_not_ready` until ready.
- [x] Dedicated animated splash screen (checking, downloading, loading, warming up, error/retry) with elapsed time, real progress, and downloaded MB; main studio stays clean.
- [x] Tests for readiness, cache sizing, migration, stage parsing, warm-up process, runner env, bridge commands/events, and error mapping.

## Phase 4.6 — Model Bundle Download and Releases (complete)

- [x] Prepare `yappy-models.zip` (both weight sets, tokenizer, all 27 preset voices) and publish it on the `models-v1` GitHub release.
- [x] First-run downloader fetches the pinned bundle URL with Range resume, emits byte progress against `totalBytes`, verifies exact size and SHA-256, unpacks safely into `~/.yappy/models`, and removes the archive.
- [x] Run local warm-up with `HF_HUB_OFFLINE=1` so the engine never contacts an external service; voice cloning works with no account or login.
- [x] Publish `v0.1.0` release with the macOS DMG and update README installation instructions (including Gatekeeper/xattr).
- [x] Tests for HTTP download, checksum mismatch, archive path safety, extraction, progress totals, and offline warm-up.

## Phase 4.7 — In-App Voice Recording and Voice Cleanup Pipeline

- [x] Record a voice in the Add Voice dialog (microphone permission on macOS/Windows) and save it as `source.wav`.
- [x] Normalize both recordings and uploaded WAV/MP3 files to mono 48 kHz 16-bit PCM WAV via `symphonia` + `rubato` + `hound`.
- [x] Add a `VoiceCleanup` stage before saving (no-op placeholder now; neural cleanup/noise suppression is a later step).
- [x] Uploaded files that fail to decode/normalize still save as before and skip cleanup.
- [x] Tests for decoding (WAV/MP3), resampling, WAV encoding, validation, cleanup stage, service pipeline, raw IPC command, and frontend bridge/recorder helpers.
- [ ] Verify microphone permission and recording manually on macOS; Windows microphone permission remains pending until tested on Windows.

## Phase 5 — Windows

- Add the Windows speech engine binary and target-specific resource layout.
- Tauri NSIS/MSI build; WebView2 bootstrapper if needed.
- Verify paths, stderr handling, SQLite, audio, and installer on Windows.
- Document Defender/SmartScreen behavior.

## Phase 6 — Release Hygiene

- `cargo test`, `pnpm test`, `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm build`, `pnpm tauri build`.
- README: install, first-run model download, data/log paths, uninstall, unsigned warnings, platform requirements.
- Remove unused Next API code, unused dependencies, and dev-only flags.
- Tag a local release and keep the build reproducible.

---

## Verification Commands

```bash
pnpm test
pnpm lint
pnpm exec tsc --noEmit
pnpm build                 # static export → out/
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri build
```

## Risks

- Tauri asset protocol range/seek behavior in WKWebView (Phase 0 gate).
- Static export incompatibility with Next flags and route handlers (Phase 0 gate).
- Windows TTS binary behavior and WebView2 availability (Phase 5).
- Model bundle release (`models-v1`) must remain published; the app downloads from its permanent asset URL.
- Rust SQLite/file-permission edge cases with existing data (Phase 1).
- `next/font/google` needs network at build time; self-host if offline builds matter.
- Unsigned macOS apps require a manual first-launch confirmation.
