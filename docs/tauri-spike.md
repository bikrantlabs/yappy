# Tauri Spike Results (Phase 0)

**Branch:** `spike/tauri`
**Date:** 2026-12-19
**Scope:** Prove Tauri v2 + static Next export + Rust backend before porting the full backend. No feature work beyond read-only commands and one dev-only probe panel.

## Gate Results

| # | Gate | Status | Notes |
|---|------|--------|-------|
| 1 | Next static export | PASS | `pnpm build` emits `out/` (4.9 MB) with routes `/` and `/_not-found`. `output: "export"` required removing `cacheComponents`, `partialPrefetching`, and `app/api/*`. `next/font/google` fetched fonts at build time. |
| 2 | Audio via asset protocol | PASS | Real `~/.yappy/outputs/a021a36f-….wav` through `convertFileSrc`: `duration=54.680`, `seekable=0.000-54.680`, seek to `27.340` worked, play started, pause at `27.569`. No custom protocol needed. |
| 3 | Native file dialog | PENDING | Dialog opens; awaiting a selected file to confirm path → `probe_voice_file`. |
| 4 | Existing DB | PASS | `rusqlite` 0.44 (bundled) opened the existing node:sqlite/WAL DB read-only and returned voices/presets/generations. Rust unit test passes with the same schema. |
| 5 | Packaged app | PENDING | Build running. |

## Webview Findings

- **Clipboard:** `navigator.clipboard.writeText` fails with `NotAllowedError` in the dev webview (no user gesture / context). Plan: use `tauri-plugin-clipboard-manager` for the copy-text button, or call it from a clipboard-write command triggered by the button click.
- **Download link:** clicking `<a download href="asset://…">` did nothing — no file in `~/Downloads`, window did not navigate. Plan: native save dialog + Rust `copy_generation` command (or Tauri download handler).
- **Hydration:** calling `isTauri()` during render caused a Next hydration mismatch because SSR sees `false` and the client sees `true`. Fix: dev-only UI renders after mount; production components must not branch on `isTauri()` during initial render.
- **Voice preview:** the UI still calls `fetch("/api/voices/preview")`, which has no route on the spike branch. It will be replaced by a Rust `preview_voice` command in Phase 2/3.
- **Next fetch failures in Tauri:** with `app/api/*` deleted, only the bridged calls (`list_voices`, `list_generations`) work. Generate, upload, delete, and preview still use HTTP and fail in the Tauri window; this is expected for the spike.
- **Data dir:** `~/.yappy` resolved via `$HOME` (with `YAPPY_DATA_DIR` override) and works on the existing database.
- **Rust toolchain constraint:** Tauri 2.13 / dialog plugin 2.9 require Rust ≥ 1.94; `Cargo.toml` sets `rust-version = "1.94"`.

## Decisions Confirmed

- Keep `~/.yappy` as the data directory.
- Static export works; no Node runtime needed at runtime.
- Tauri asset protocol is sufficient for audio playback and seeking — no custom `yappy-audio://` protocol required.
- Next Phase: proceed to Phase 1 (Rust core), then Phase 2/3, using clipboard-manager and native save dialog for the two webview gaps.
