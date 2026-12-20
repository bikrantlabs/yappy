# Tauri Spike Results (Phase 0)

**Branch:** `spike/tauri`
**Date:** 2026-12-19
**Scope:** Prove Tauri v2 + static Next export + Rust backend before porting the full backend. No feature work beyond read-only commands and one dev-only probe panel.

## Gate Results

| # | Gate | Status | Notes |
|---|------|--------|-------|
| 1 | Next static export | PASS | `pnpm build` emits `out/` (4.9 MB) with routes `/` and `/_not-found`. `output: "export"` required removing `cacheComponents`, `partialPrefetching`, and `app/api/*`. `next/font/google` fetched fonts at build time. |
| 2 | Audio via asset protocol | PASS | Real `~/.yappy/outputs/a021a36f-….wav` through `convertFileSrc`: `duration=54.680`, `seekable=0.000-54.680`, seek to `27.340` worked, play started, pause at `27.569`. No custom protocol needed. |
| 3 | Native file dialog | PASS | `tauri-plugin-dialog`'s JS `open()` started the macOS panel service but no visible picker window appeared. Replaced with a Rust `pick_voice_file` command using standalone `rfd::AsyncFileDialog` (no parent-window sheet), which showed a native **Open** window and returned `/Users/bikrant/Downloads/villager.mp3`. `probe_voice_file` verified on real WAV and MP3 (unit test). |
| 4 | Existing DB | PASS | `rusqlite` 0.44 (bundled) opened the existing node:sqlite/WAL DB read-only and returned voices/presets/generations. Rust unit test passes with the same schema. |
| 5 | Packaged app | PASS | `pnpm tauri build` produced `Yappy.app` (34.88 MiB) and `Yappy_0.1.0_aarch64.dmg` (15.31 MiB) with the speech engine bundled at `Contents/Resources/bin/`. Launching the packaged binary loaded the static UI, read the DB, and passed the same audio probe (`duration=54.680`, `seekable=0.000-54.680`, seek to `27.340`, play/pause) under the production CSP. |

## Webview Findings

- **Clipboard:** `navigator.clipboard.writeText` failed with `NotAllowedError` in the dev webview (no user gesture / context). Resolved in Phase 4 with the native `copy_text` command (Rust `pbcopy` on macOS).
- **Download link:** clicking `<a download href="asset://…">` did nothing — no file in `~/Downloads`, window did not navigate. Resolved in Phase 4 with the native save dialog (`save_generation`) and a Rust file copy.
- **Hydration:** calling `isTauri()` during render caused a Next hydration mismatch because SSR sees `false` and the client sees `true`. Fix: dev-only UI renders after mount; production components must not branch on `isTauri()` during initial render.
- **File dialog:** use a Rust command with standalone `rfd::AsyncFileDialog` rather than `@tauri-apps/plugin-dialog` on macOS — the plugin's panel did not appear as a visible window in the dev app, while standalone `rfd` did. The dialog plugin dependency was removed.
- **No autoplay probes:** dev-only spike components must not auto-play audio, auto-open dialogs, or auto-click downloads on launch; probes are now manual or metadata-only.
- **Voice preview:** during the spike the UI still called `fetch("/api/voices/preview")`, which had no route on the spike branch. Resolved in Phases 2–3 with the Rust `preview_voice` command.
- **Next fetch failures in Tauri:** during the spike, with `app/api/*` deleted, generate, upload, delete, and preview used HTTP and failed in the Tauri window. Resolved in Phases 2–3 by moving all operations to Rust `invoke` commands.
- **Data dir:** `~/.yappy` resolved via `$HOME` (with `YAPPY_DATA_DIR` override) and works on the existing database.
- **Model cache:** speech engine child processes are spawned with `HF_HUB_CACHE=~/.yappy/models`, `HUGGINGFACE_HUB_CACHE=~/.yappy/models`, and `HF_HUB_OFFLINE=1` so models live with Yappy's data and never reach the network. First-run setup is gated by a dedicated splash screen driven by `get_model_status`, `prepare_model`, and `model-progress` events. If the local cache is incomplete, Yappy downloads `yappy-models.zip` from the `models-v1` GitHub release (resuming partial downloads), verifies its pinned byte size and SHA-256, unpacks it safely into `~/.yappy/models`, and runs an offline warm-up. Legacy model folders in `~/.cache/huggingface/hub` are migrated on first setup.
- **Model bundle:** `yappy-models.zip` contains both model weight sets, the tokenizer, and all 27 preset voice embeddings, so preset voices and voice cloning work without any external account or login. The downloaded archive is removed after a successful unpack.
- **Rust toolchain constraint:** Tauri 2.13 / dialog plugin 2.9 require Rust ≥ 1.94; `Cargo.toml` sets `rust-version = "1.94"`.
- **Menu and external links:** the macOS Help menu opens the GitHub repository/issues, the data folder, and the logs folder via Rust `open_target`. Window navigation is restricted; external links open in the system browser instead of navigating the webview.

## Decisions Confirmed

- Keep `~/.yappy` as the data directory.
- Static export works; no Node runtime needed at runtime.
- Tauri asset protocol is sufficient for audio playback and seeking — no custom `yappy-audio://` protocol required.
- Production CSP (`default-src 'self'; media-src 'self' asset: http://asset.localhost; connect-src ipc: http://ipc.localhost; object-src 'none'; base-uri 'self'; form-action 'self'`) does not block asset-protocol audio.
- Packaged app is fully functional; Phase 4 removed the dev-only spike panels and added the native save dialog and clipboard commands.

## Spike Artifacts

- Build outputs: `src-tauri/target/release/bundle/macos/Yappy.app`, `src-tauri/target/release/bundle/dmg/Yappy_0.1.0_aarch64.dmg`.
- The dev-only probe components (`SpikeAudioProbe.tsx`, `SpikePanel.tsx`) and `NEXT_PUBLIC_YAPPY_SPIKE` flag were removed in Phase 4.
