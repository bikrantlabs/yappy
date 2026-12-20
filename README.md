# Yappy

A small local desktop voice studio for generating speech with Pocket TTS. The macOS app bundles the Pocket TTS executable and a static React UI; no Node.js, terminal, or local HTTP server is needed at runtime.

## Install (macOS)

1. Open `Yappy_0.1.0_aarch64.dmg` (built at `src-tauri/target/release/bundle/dmg/`).
2. Drag **Yappy** into **Applications**.
3. Launch it from Applications or Spotlight.

The build is unsigned and not notarized, so macOS Gatekeeper will warn on first launch. Right-click (Control-click) **Yappy** in Applications, choose **Open**, then confirm **Open** in the dialog. This is only needed once for that copy of the app. If you prefer, you can also clear the quarantine flag from a terminal:

```bash
xattr -dr com.apple.quarantine /Applications/Yappy.app
```

### Requirements

- macOS on Apple Silicon (the bundled `pocket-tts` executable is an arm64 macOS binary)
- Network access on first use so Pocket TTS can download its model files into the Hugging Face cache (`~/.cache/huggingface/`). Later launches use the cached model.
- For Windows, a Windows build of `pocket-tts.exe` is still needed.

## Using Yappy

- **First launch:** the app opens to an empty studio. Add a WAV or MP3 voice sample with **Add voice**, or use a built-in preset voice.
- **First generation or preview:** Pocket TTS may take longer while it downloads and prepares model files.
- **Recent renders:** generated audio is saved locally and listed in the history drawer.
- **Download audio:** the download button opens a native save dialog and copies the WAV to the location you choose.
- **Help menu:** opens the GitHub repository and issue tracker, shows the data folder, and shows the logs folder.

Voice samples should only be used with the speaker's explicit, lawful consent.

## Local files

All app-managed files stay outside the repository in `~/.yappy/`:

- `yappy.sqlite` — voice and generation history
- `voices/<id>/source.wav` or `source.mp3` — uploaded reference audio
- `voices/<id>/voice.safetensors` — reusable Pocket TTS voice state
- `outputs/<id>.wav` — generated audio
- `previews/<hash>.wav` — cached voice previews
- `logs/yappy.log` — structured application log, rotated at 10 MB and retaining up to five rotated files

To uninstall, delete **Yappy** from Applications. Delete `~/.yappy/` to remove voices, renders, and logs; delete the Pocket TTS model directory under `~/.cache/huggingface/hub/` if you also want to remove the downloaded model cache.

## Development

### Requirements

- macOS on Apple Silicon
- Node.js 24 or newer and pnpm
- Rust 1.94 or newer with the `aarch64-apple-darwin` target

### Run and build

```bash
pnpm install
pnpm tauri dev      # run the desktop app with hot reload
pnpm tauri build    # build Yappy.app and the DMG
```

`pnpm build` alone runs the static Next.js export to `out/`; `pnpm tauri build` bundles that export, the app icons, and `bin/pocket-tts` into:

- `src-tauri/target/release/bundle/macos/Yappy.app`
- `src-tauri/target/release/bundle/dmg/Yappy_0.1.0_aarch64.dmg`

To regenerate the icon set after changing `src-tauri/app-icon.png` (a 1024×1024 square PNG), run:

```bash
pnpm tauri icon src-tauri/app-icon.png
```

### Checks

```bash
pnpm test
pnpm lint
pnpm exec tsc --noEmit
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo fmt --manifest-path src-tauri/Cargo.toml --check
```
