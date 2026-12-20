# Yappy

A small local desktop voice studio for generating speech on your Mac. The app bundles a speech engine and a static React UI, so there is no Node.js, terminal, account, or local server needed at runtime.

## Install (macOS)

1. Download **[Yappy_0.1.0_aarch64.dmg](https://github.com/bikrantlabs/yappy/releases/download/v0.1.0/Yappy_0.1.0_aarch64.dmg)**.
2. Open the DMG and drag **Yappy** into **Applications**.
3. Launch **Yappy** from Applications or Spotlight.

The app is unsigned and not notarized, so macOS Gatekeeper will warn on first launch. Right-click (Control-click) **Yappy** in Applications, choose **Open**, then confirm **Open** in the dialog. This is only needed once for that copy of the app. If you prefer, you can also clear the quarantine flag from a terminal:

```bash
xattr -dr com.apple.quarantine /Applications/Yappy.app
```

### First launch

On first launch, Yappy shows a setup splash while it downloads the model bundle from GitHub (about 469 MB), verifies it, unpacks it into `~/.yappy/models/`, and warms it up. The splash reports real download progress and has **Try again** / **Show logs** if anything goes wrong. Partial downloads are kept, so retrying can resume.

After setup, the models are cached locally and later launches open straight to the studio, offline. You do not need to install anything else or sign in to any service. Built-in voices and voice cloning work out of the box.

### Requirements

- macOS on Apple Silicon
- Internet access on first launch to download the model bundle
- About 1.2 GB of free disk space during setup (~600 MB after the archive is removed)

## Using Yappy

- **Generate speech:** type some text, pick a voice, and press **Generate**. Built-in voices work immediately.
- **Add a voice:** choose **Add voice**, upload a WAV or MP3 reference sample (up to 25 MB), and save it. Cloned voices are saved locally and ready to use.
- **Preview:** play a short sample of any voice before generating.
- **Recent renders:** generated audio is saved locally and listed in the history drawer. Delete renders you no longer need.
- **Download audio:** the download button opens a native save dialog and copies the WAV to the location you choose.
- **Help menu:** opens the GitHub repository and issue tracker, shows the data folder, and shows the logs folder.

Voice samples should only be used with the speaker's explicit, lawful consent.

## Local files

All app-managed files stay outside the repository in `~/.yappy/`:

- `yappy.sqlite` — voice and generation history
- `voices/<id>/source.wav` or `source.mp3` — uploaded reference audio
- `voices/<id>/voice.safetensors` — reusable voice state
- `outputs/<id>.wav` — generated audio
- `previews/<hash>.wav` — cached voice previews
- `logs/yappy.log` — structured application log, rotated at 10 MB and retaining up to five rotated files
- `models/` — model cache (previously `~/.cache/huggingface/hub/`; existing model folders there are copied over automatically on first setup)

To uninstall, delete **Yappy** from Applications. Delete `~/.yappy/` to remove voices, renders, logs, and the downloaded models.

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

`pnpm build` alone runs the static Next.js export to `out/`; `pnpm tauri build` bundles that export, the app icons, and the speech engine binary into:

- `src-tauri/target/release/bundle/macos/Yappy.app`
- `src-tauri/target/release/bundle/dmg/Yappy_0.1.0_aarch64.dmg`

The model bundle (`yappy-models.zip`) is hosted on the `models-v1` GitHub release and downloaded automatically on first launch. Its pinned URL, byte size, and SHA-256 are defined in `src-tauri/src/models.rs`.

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
