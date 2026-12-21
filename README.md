# Yappy

A small local desktop voice studio for generating speech on your computer built with Rust and Tauri.
<table>
  <tr>
    <td><img src="public/promo-shots/yappy-shot-1-hero.png"></td>
    <td><img src="public/promo-shots/yappy-shot-2-voice-cloning.png"></td>
  </tr>
  <tr>
    <td><img src="public/promo-shots/yappy-shot-3-lightweight.png"></td>
    <td><img src="public/promo-shots/yappy-shot-4-local-free.png"></td>
  </tr>
</table>

## Install (macOS)

1. Download **[Yappy_0.1.0_aarch64.dmg](https://github.com/bikrantlabs/yappy/releases/download/v0.1.0/Yappy_0.1.0_aarch64.dmg)**.
2. Open the DMG and drag **Yappy** into **Applications**.
3. Launch **Yappy** from Applications or Spotlight.

The app is unsigned and not notarized, so macOS Gatekeeper will warn on first launch. Run this in the terminal:
```bash
xattr -dr com.apple.quarantine /Applications/Yappy.app
```

### First launch

On first launch, Yappy downloads the required models (about 469 MB), verifies it, and warms it up.

After setup, the models are cached locally and later launches open straight to the studio, offline. You do not need to install anything else afterwards.

### Requirements

- macOS on Apple Silicon
- Internet access on first launch to download the model bundle
- About 1.2 GB of free disk space during setup (~600 MB after the archive is removed)

## Using Yappy

- **Generate speech:** type some text, pick a voice, and press **Generate**. Built-in voices work immediately.
- **Add a voice:** choose **Add voice**, then upload a WAV or MP3 reference sample (up to 25 MB) or record with your microphone (up to 2 minutes). Recordings and readable uploads are normalized to mono 48 kHz WAV before saving. Cloned voices are saved locally and ready to use.
  - On macOS, Yappy asks for microphone access the first time you record; allow it in **System Settings → Privacy & Security → Microphone** if needed. On Windows, allow microphone access in **Settings → Privacy & security → Microphone** for desktop apps.
- **Preview:** play a short sample of any voice before generating.
- **Recent renders:** generated audio is saved locally and listed in the history drawer. Delete renders you no longer need.
- **Download audio:** the download button opens a native save dialog and copies the WAV to the location you choose.

Voice samples should only be used with the speaker's explicit, lawful consent.

&nbsp;

## Uninstall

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

The model bundle (`yappy-models.zip`) is hosted on the [models-v1](https://github.com/bikrantlabs/yappy/releases/tag/models-v1) GitHub release and downloaded automatically on first launch. Its pinned URL, byte size, and SHA-256 are defined in `src-tauri/src/models.rs`.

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
