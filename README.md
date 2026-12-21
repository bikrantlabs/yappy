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

On first launch, Yappy downloads the required models (about 469 MB), verifies them, and warms them up.

After setup, the models are cached locally and later launches open straight to the studio, offline. You do not need to install anything else afterwards.

Data, logs, and models are stored in `~/.yappy` (`%USERPROFILE%\.yappy` on Windows).

### Requirements

- macOS on Apple Silicon
- Internet access on first launch to download the model bundle
- About 1.2 GB of free disk space during setup (~600 MB after the archive is removed)

## Install (Windows)

Build the Windows installer from source with `pnpm tauri build` (see [Development](#development)), or download the published installer from the [Releases](https://github.com/bikrantlabs/yappy/releases) page when available.

1. Run **Yappy_0.1.0_x64-setup.exe** (or the `.msi` installer) and follow the installer prompts.
2. Launch **Yappy** from the Start menu.
3. On first launch, Yappy downloads the models (about 469 MB), verifies them, and warms them up.

The installer is unsigned, so Windows SmartScreen may show **Windows protected your PC**. Click **More info** → **Run anyway**. If the downloaded installer is blocked, right-click it → **Properties** → check **Unblock**, or run:

```powershell
Unblock-File .\Yappy_0.1.0_x64-setup.exe
```

Some antivirus tools may flag the bundled speech engine (`pocket-tts.exe`) because it is an unsigned local executable. If Windows Defender quarantines it, restore and allow it, or add an exclusion for the Yappy install folder.

### Requirements (Windows)

- Windows 10 or 11 (64-bit)
- WebView2 runtime (the installer runs the WebView2 bootstrapper automatically if it is missing)
- Internet access on first launch to download the model bundle
- About 1.2 GB of free disk space during setup (~600 MB after the archive is removed)

## Using Yappy

- **Generate speech:** type some text, pick a voice, and press **Generate**. Built-in voices work immediately.
- **Add a voice:** choose **Add voice**, upload a WAV or MP3 reference sample (up to 25 MB), and save it. Cloned voices are saved locally and ready to use.
- **Preview:** play a short sample of any voice before generating.
- **Recent renders:** generated audio is saved locally and listed in the history drawer. Delete renders you no longer need.
- **Download audio:** the download button opens a native save dialog and copies the WAV to the location you choose.

Voice samples should only be used with the speaker's explicit, lawful consent.

&nbsp;

## Uninstall

- **macOS:** delete **Yappy** from Applications.
- **Windows:** uninstall **Yappy** from Settings → Apps → Installed apps (or run the uninstaller).

Delete `~/.yappy/` (`%USERPROFILE%\.yappy` on Windows) to remove voices, renders, logs, and the downloaded models.

## Development

### Requirements

- macOS on Apple Silicon, or Windows 10/11 (64-bit)
- Node.js 24 or newer and pnpm
- Rust 1.94 or newer
  - macOS: `aarch64-apple-darwin` target
  - Windows: `x86_64-pc-windows-msvc` target and Microsoft C++ Build Tools (Desktop development with C++)
- Speech engine binary in `bin/`:
  - macOS: `bin/pocket-tts`
  - Windows: `bin/pocket-tts.exe`

### Run and build

```bash
pnpm install
pnpm tauri dev      # run the desktop app with hot reload
pnpm tauri build    # build the installer for the current platform
```

`pnpm build` alone runs the static Next.js export to `out/`; `pnpm tauri build` bundles that export, the app icons, and the platform speech engine binary.

On macOS:

- `src-tauri/target/release/bundle/macos/Yappy.app`
- `src-tauri/target/release/bundle/dmg/Yappy_0.1.0_aarch64.dmg`

On Windows (run `pnpm tauri build` from the repository root after placing `bin/pocket-tts.exe`):

- `src-tauri/target/release/bundle/nsis/Yappy_0.1.0_x64-setup.exe`
- `src-tauri/target/release/bundle/msi/Yappy_0.1.0_x64_en-US.msi`

Tauri downloads NSIS/WiX automatically on the first Windows build, so that build needs internet access. The installer uses the WebView2 download bootstrapper when WebView2 is missing, which also needs internet access. Platform bundle settings live in `src-tauri/tauri.macos.conf.json` and `src-tauri/tauri.windows.conf.json`; the Windows config bundles `bin/pocket-tts.exe` to `bin/pocket-tts.exe` next to the installed app, uses NSIS/MSI installers, and installs per-user without requiring administrator access.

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
