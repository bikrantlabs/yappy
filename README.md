# Yappy

A small local web UI for the Pocket TTS executable bundled at `bin/pocket-tts`.

## Requirements

- macOS on Apple Silicon (the included executable is an arm64 macOS binary)
- Node.js 24 or newer
- pnpm

## Run locally

1. Install dependencies with `pnpm install`.
2. Start the app with `pnpm dev`.
3. Open [http://localhost:3000](http://localhost:3000).

The first voice export or generation may take longer while Pocket TTS prepares its model files. The app calls the bundled binary directly. To use a different compatible Pocket TTS executable, set the server-side `POCKET_TTS_BIN` environment variable to its absolute path before starting Next.js.

## Local files

All app-managed files are stored outside this repository in `~/.yappy/`:

- `yappy.sqlite` — voice and generation history
- `voices/<id>/source.wav` or `source.mp3` — uploaded reference audio
- `voices/<id>/voice.safetensors` — reusable Pocket TTS voice state
- `outputs/<id>.wav` — generated audio
- `logs/yappy.log` — structured application log, rotated daily or at 10 MB, retaining up to five rotated files

The web app is intended for local use only. Voice samples should only be used with the speaker's explicit, lawful consent.

## Development checks

- `pnpm test`
- `pnpm lint`
- `pnpm exec tsc --noEmit`
- `pnpm build`
