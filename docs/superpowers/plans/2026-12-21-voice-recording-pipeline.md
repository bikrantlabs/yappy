# In-App Voice Recording and Audio Normalization Pipeline

**Branch:** `feature/voice-recording` (branched from `main`)

**Goal:** Let users record a voice in the Add Voice dialog and route both recordings and uploaded WAV/MP3 files through a single pipeline:

```
record / upload -> decode or capture -> mono 48 kHz PCM -> voice cleanup hook (no-op for now) -> source.wav -> export-voice -> DB
```

**Architecture:** The webview captures raw microphone PCM with the Web Audio API and sends it to Rust through a raw Tauri IPC body. Rust owns normalization: `symphonia` decodes uploaded WAV/MP3 files, `rubato` resamples to 48 kHz, a `VoiceCleanup` trait is the future noise-suppression seam, and `hound` writes the canonical 16-bit mono 48 kHz `source.wav`. Uploaded files that fail to decode or normalize keep today's behavior: the original file is saved, cleanup is skipped, and `export-voice` still runs.

**Tech stack:** Tauri v2 raw IPC (`tauri::ipc::Request`), `symphonia` 0.6.1, `rubato` 5.1.1, `hound` 3.5.1, Web Audio API + `ScriptProcessorNode`, React 19, Vitest.

**Assumptions:**
- Canonical audio format is **mono, 48 kHz, 16-bit PCM WAV**. The user confirmed 48 kHz; mono 16-bit PCM is the default speech reference format and is isolated in `audio.rs` if it needs to change.
- Maximum recording length is **120 seconds**; minimum is **0.5 seconds**.
- The cleanup stage is a trait with a no-op implementation. If cleanup later returns an error, the pipeline logs it and saves the normalized but uncleaned audio rather than losing the recording.
- Microphone capture requests raw audio (`echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`) so cleanup remains deterministic in our pipeline.
- macOS needs `NSMicrophoneUsageDescription` and the hardened-runtime audio-input entitlement. Windows WebView2 permission requests are handled by Tauri's `on_permission_request`; Windows OS microphone privacy must still allow desktop apps.

---

## Task 1 — Rust audio normalization module

**Files:**
- Modify: `src-tauri/Cargo.toml`
- Create: `src-tauri/src/audio.rs`
- Create: `src-tauri/tests/fixtures/tone-44k.mp3` (small generated MP3 fixture)
- Modify: `src-tauri/src/lib.rs` (add `mod audio;`)

**Dependencies:**

```toml
symphonia = { version = "0.6.1", default-features = false, features = ["wav", "pcm", "mp3", "id3v2"] }
rubato = "5.1.1"
hound = "3.5.1"
```

**Interfaces:**

```rust
pub const TARGET_SAMPLE_RATE: u32 = 48_000;
pub const TARGET_CHANNELS: u16 = 1;
pub const TARGET_BITS_PER_SAMPLE: u16 = 16;
pub const MIN_SAMPLE_RATE: u32 = 8_000;
pub const MAX_SAMPLE_RATE: u32 = 192_000;

#[derive(Debug, Clone, PartialEq)]
pub struct MonoAudio {
    pub samples: Vec<f32>,
    pub sample_rate: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AudioError {
    UnsupportedFormat(String),
    DecodeFailed(String),
    UnsupportedSampleRate(u32),
    ResampleFailed(String),
    EncodeFailed(String),
}

pub fn decode_file(path: &Path) -> Result<MonoAudio, AudioError>;
pub fn decode_bytes(bytes: &[u8], extension: &str) -> Result<MonoAudio, AudioError>;
pub fn resample_mono(samples: &[f32], from_rate: u32, to_rate: u32) -> Result<Vec<f32>, AudioError>;
pub fn normalize(samples: Vec<f32>, sample_rate: u32) -> Result<Vec<f32>, AudioError>;
pub fn encode_wav_48k_mono(samples: &[f32]) -> Result<Vec<u8>, AudioError>;
pub fn samples_from_le_bytes(bytes: &[u8]) -> Result<Vec<f32>, AudioError>;
pub fn samples_to_le_bytes(samples: &[f32]) -> Vec<u8>;
```

**Implementation notes:**
- Symphonia 0.6 API: `symphonia::default::get_probe().probe(&hint, MediaSourceStream::new(...), FormatOptions::default(), MetadataOptions::default())`; select `format.default_track(TrackType::Audio)`; `get_codecs().make_audio_decoder(codec_params.audio().unwrap(), &AudioDecoderOptions::default())`; loop `format.next_packet()`; decode with `decoder.decode(&packet)`; `audio_buf.copy_to_slice_interleaved(&mut buffer)`; average channels to mono. Skip `DecodeError` packets, fail if no samples were decoded.
- Use `Hint` with the file extension so MP3/WAV probing is deterministic.
- `resample_mono` returns the input unchanged when rates match. Otherwise use `rubato::Fft::<f32>::new(from_rate as usize, to_rate as usize, 1024, 1, FixedSync::Both)` and `process_all` with a one-channel interleaved buffer. Reject rates outside `MIN_SAMPLE_RATE..=MAX_SAMPLE_RATE`.
- `encode_wav_48k_mono` writes `hound::WavSpec { channels: 1, sample_rate: 48_000, bits_per_sample: 16, sample_format: hound::SampleFormat::Int }` into a `Cursor<Vec<u8>>`; clamp samples to `[-1.0, 1.0]` and scale to `i16`.
- `samples_from_le_bytes` rejects empty input and non-multiple-of-4 lengths; `samples_to_le_bytes` is the inverse helper for tests/fixtures.
- Generate `tone-44k.mp3` once with `ffmpeg`/`lame` (0.5 s 440 Hz mono 44.1 kHz) and commit it for a deterministic MP3 decode test.

**TDD steps:**
1. Write `audio.rs` tests first:
   - `decodes_wav_and_downmixes_stereo_to_mono`: build a stereo WAV with hound (e.g. left = 0.5, right = -0.5), decode, assert mono samples average to ~0 and sample rate preserved.
   - `decodes_mp3_fixture_and_resamples_to_48k`: `decode_bytes(include_bytes!("../tests/fixtures/tone-44k.mp3"), "mp3")`, assert non-empty, ~44.1 kHz, and `normalize` returns ~0.5 s at 48 kHz.
   - `resamples_44k_to_48k_preserves_duration`: 44,100 samples of a sine -> 48,000 samples (allow ±2 samples).
   - `encodes_48k_mono_16bit_wav`: encode known samples, read back with hound, assert spec is mono/48 kHz/16-bit Int and sample values match within 1 LSB; also assert clamping beyond ±1.0.
   - `parses_little_endian_f32_pcm`: round-trip `samples_to_le_bytes` -> `samples_from_le_bytes`; reject empty and `3`-byte input.
2. Run `cargo test --manifest-path src-tauri/Cargo.toml audio` and confirm failures (compile errors count as red).
3. Implement `audio.rs` and add `mod audio;` to `lib.rs`.
4. Run the focused tests until green.
5. Run `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, and full `cargo test`.
6. Commit: `Add 48 kHz voice audio normalization`.

---

## Task 2 — Cleanup stage seam

**Files:**
- Create: `src-tauri/src/cleanup.rs`
- Modify: `src-tauri/src/lib.rs` (add `mod cleanup;`)

**Interfaces:**

```rust
pub trait VoiceCleanup: Send + Sync {
    /// Mutates mono 48 kHz samples in place. Returns a detail string on failure.
    fn cleanup(&self, samples: &mut Vec<f32>) -> Result<(), String>;
}

pub struct NoopVoiceCleanup;

impl VoiceCleanup for NoopVoiceCleanup {
    fn cleanup(&self, _samples: &mut Vec<f32>) -> Result<(), String> {
        Ok(())
    }
}
```

**TDD steps:**
1. Add tests: no-op leaves samples untouched; a fake cleanup implementation can modify samples and return an error.
2. Confirm red, implement, confirm green.
3. Commit with Task 1 or separately: `Add voice cleanup pipeline stage`.

---

## Task 3 — Recording validation limits

**Files:**
- Modify: `src-tauri/src/validation.rs`

**Interfaces:**

```rust
pub const MIN_RECORDING_SECONDS: f64 = 0.5;
pub const MAX_RECORDING_SECONDS: u32 = 120;

pub fn validate_voice_name(name: &str) -> Result<String, AppError>;
pub fn validate_recording(sample_rate: u32, sample_count: usize) -> Result<(), AppError>;
```

**Rules/messages:**
- `validate_voice_name`: trim; empty or >80 chars -> `"Voice names must be between 1 and 80 characters."` (same message as uploads).
- `validate_recording`:
  - `sample_rate` outside `audio::MIN_SAMPLE_RATE..=audio::MAX_SAMPLE_RATE` -> `"The microphone sample rate is not supported."`
  - duration `< MIN_RECORDING_SECONDS` -> `"Record at least half a second of audio."`
  - duration `> MAX_RECORDING_SECONDS` -> `"Recordings must be 2 minutes or shorter."`
- Refactor `validate_voice_upload` to reuse `validate_voice_name` only for the non-empty name branch; keep filename-derived fallback for uploads.

**TDD steps:**
1. Add tests for valid/invalid names, short/long recordings, unsupported rates.
2. Red -> implement -> green.
3. Commit: `Validate recorded voice input`.

---

## Task 4 — Service pipeline and recorded voice save

**Files:**
- Modify: `src-tauri/src/service.rs`
- Modify: `src-tauri/src/logger.rs` only if a `warn` helper is missing (use existing `logger::warn` style).

**TtsService changes:**
- Add `cleanup: Arc<dyn VoiceCleanup>` field; `new` and test `with_runner` default to `Arc::new(NoopVoiceCleanup)`.
- Add test helper `#[cfg(test)] pub fn with_cleanup(mut self, cleanup: Arc<dyn VoiceCleanup>) -> Self`.
- Extract shared storage/export/persist helper:
  ```rust
  fn store_voice(
      &self,
      name: &str,
      source_file_name: &str,
      source_bytes: &[u8],
  ) -> Result<VoiceDto, AppError>;
  ```
  It creates `voices/<id>/`, writes the private source file, runs `export-voice`, verifies the tensor, sets permissions, inserts DB row, and cleans up the voice directory on failure.
- Refactor `add_voice(name, source_path)`:
  1. Keep metadata/size/bytes/extension/name validation.
  2. Try normalization:
     ```rust
     let normalized = audio::decode_bytes(&bytes, &validated.extension)
         .and_then(|decoded| audio::normalize(decoded.samples, decoded.sample_rate));
     ```
     On success: run cleanup best-effort (`if let Err(detail) = self.cleanup.cleanup(&mut samples) { logger::warn(...) }`), encode WAV 48 kHz mono, call `store_voice(&validated.name, "source.wav", &wav_bytes)`.
  3. On decode/normalize/encode failure: log `voice_normalization_skipped` (warn/info) with the detail, and call `store_voice(&validated.name, &format!("source.{}", validated.extension), &bytes)` so uploads never break because of conversion.
- Add:
  ```rust
  pub fn add_recorded_voice(
      &self,
      name: &str,
      samples: &[f32],
      sample_rate: u32,
  ) -> Result<VoiceDto, AppError>;
  ```
  1. `validation::validate_voice_name(name)?`.
  2. Reject non-finite samples (`"The recording contained invalid audio samples."`) and call `validation::validate_recording(sample_rate, samples.len())?`.
  3. `let mut normalized = audio::resample_mono(samples, sample_rate, audio::TARGET_SAMPLE_RATE)...` mapped to `AppError::invalid_input` or internal as appropriate.
  4. Run cleanup best-effort; encode WAV 48 kHz mono; call `store_voice(&name, "source.wav", &wav_bytes)`.

**TDD steps (add to existing `service.rs` tests):**
1. Keep existing `add_voice_copies_source_exports_tensor_and_persists_record` (fake non-audio bytes exercise fallback and still save original `source.wav` bytes).
2. Add `add_voice_normalizes_valid_wav_to_48k_mono_source`: write a real 24 kHz or stereo WAV via hound, call `add_voice`, read `record.source_path` with hound, assert mono/48 kHz/16-bit and expected duration.
3. Add `add_voice_runs_cleanup_stage_on_normalized_audio`: inject a fake `VoiceCleanup` that records the sample rate context and scales samples (or replaces them), assert saved WAV reflects cleanup output and cleanup was called once.
4. Add `add_voice_falls_back_when_cleanup_is_not_available`: corrupt bytes -> fallback original file, cleanup not called (or called only on normalized path; assert not called for fallback).
5. Add `add_recorded_voice_normalizes_and_saves`: feed 24 kHz mono sine f32 samples, assert `source.wav` is mono/48 kHz/16-bit, duration ~expected, export args use `source.wav`, DB row exists.
6. Add `add_recorded_voice_validates_name_length_and_sample_bounds`: empty name, too short (<0.5 s), too long (>120 s), bad sample rate, NaN sample -> invalid_input and no runner calls / no voice directory.
7. Red -> implement -> green.
8. Run full cargo test/clippy/fmt.
9. Commit: `Route uploaded and recorded voices through 48 kHz pipeline`.

---

## Task 5 — Raw IPC command for recordings

**Files:**
- Modify: `src-tauri/src/commands.rs`
- Modify: `src-tauri/src/lib.rs` (register `commands::add_recorded_voice`)

**Command:**

```rust
#[tauri::command(async)]
pub fn add_recorded_voice(
    state: tauri::State<'_, TtsRuntime>,
    request: tauri::ipc::Request<'_>,
) -> Result<db::VoiceDto, AppError>;
```

**Implementation details:**
- Require `state.ensure_model_ready()` like `add_voice`.
- Accept only `tauri::ipc::InvokeBody::Raw(bytes)`; otherwise return `AppError::invalid_input("Could not read the recording.")`.
- Read headers:
  - `x-voice-name`: percent-decoded UTF-8 (`encodeURIComponent` from JS).
  - `x-sample-rate`: decimal `u32`.
  - Missing/invalid headers -> `AppError::invalid_input("Could not read the recording.")` (or specific name/rate error).
- Decode PCM with `audio::samples_from_le_bytes(bytes)`; map errors to `AppError::invalid_input("Record something before saving the voice.")` or `"Could not read the recording."`.
- Call `state.service().add_recorded_voice(&name, &samples, sample_rate)`, report failures with `report_failure("api_request_failed", error)`, log `voice_saved` with `("source", "recording")`.
- Add small pure helpers with unit tests:
  - `percent_decode_utf8(value: &str) -> Option<String>` (handles `%XX`, plus literal UTF-8/ASCII; rejects invalid escapes/invalid UTF-8).
  - Header parsing helper (e.g. `parse_recording_headers(headers: &HeaderMap) -> Result<(String, u32), AppError>`) tested with `HeaderMap::new()` and `HeaderValue::from_static`.

**TDD steps:**
1. Add tests for percent decoding (`"My%20voice"`, unicode `%C3%A9`, malformed `%2`, invalid UTF-8) and header parsing (valid name/rate, missing name, bad rate).
2. Red -> implement -> green.
3. Register the command in `generate_handler!`.
4. Run cargo test/clippy/fmt.
5. Commit: `Add raw IPC command for recorded voices`.

---

## Task 6 — Microphone permission configuration

**Files:**
- Create: `src-tauri/Info.plist`
- Create: `src-tauri/Entitlements.plist`
- Modify: `src-tauri/tauri.conf.json`
- Modify: `src-tauri/src/lib.rs`

**Changes:**
- `src-tauri/Info.plist`:
  ```xml
  <?xml version="1.0" encoding="UTF-8"?>
  <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
  <plist version="1.0">
  <dict>
    <key>NSMicrophoneUsageDescription</key>
    <string>Yappy uses your microphone to record a voice sample for voice cloning.</string>
  </dict>
  </plist>
  ```
- `src-tauri/Entitlements.plist`:
  ```xml
  <?xml version="1.0" encoding="UTF-8"?>
  <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
  <plist version="1.0">
  <dict>
    <key>com.apple.security.device.audio-input</key>
    <true/>
  </dict>
  </plist>
  ```
- `tauri.conf.json` under `bundle`:
  ```json
  "macOS": {
    "infoPlist": "Info.plist",
    "entitlements": "Entitlements.plist"
  }
  ```
- In `WebviewWindowBuilder::from_config(...)` chain:
  ```rust
  .on_permission_request(|_, kind| match kind {
      tauri::webview::PermissionKind::Microphone => tauri::webview::PermissionResponse::Allow,
      _ => tauri::webview::PermissionResponse::Default,
  })
  ```
- Verification after build: inspect `Yappy.app/Contents/Info.plist` for `NSMicrophoneUsageDescription` and `codesign -d --entitlements :-` for `com.apple.security.device.audio-input`.

**Commit:** `Allow microphone access in desktop webview`.

---

## Task 7 — Frontend bridge for recorded voices

**Files:**
- Modify: `app/components/studio/tauri-bridge.ts`
- Modify: `tests/studio/tauri-bridge.test.ts`

**Interface:**

```ts
export async function addRecordedVoice(
  name: string,
  samples: Float32Array,
  sampleRate: number,
): Promise<Voice>
```

**Implementation:**
- Send raw little-endian Float32 PCM view:
  ```ts
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  return await invoke<Voice>("add_recorded_voice", bytes, {
    headers: {
      "x-voice-name": encodeURIComponent(name),
      "x-sample-rate": String(sampleRate),
    },
  });
  ```
- Wrap errors with existing `toError`.
- Test: mock `invoke`, call `addRecordedVoice("Evening host", new Float32Array([0, 0.5]), 48000)`, assert command name, raw `Uint8Array` bytes, headers (encoded name, sample rate), and error normalization.

**TDD steps:** add failing bridge test -> implement -> run `pnpm test -- tests/studio/tauri-bridge.test.ts` -> commit: `Add recorded voice bridge command`.

---

## Task 8 — Recorder helpers

**Files:**
- Create: `app/components/studio/recorder.ts`
- Create: `tests/studio/recorder.test.ts`

**Interfaces:**

```ts
export const MAX_RECORDING_SECONDS = 120;
export const MIN_RECORDING_SECONDS = 0.5;

export interface RecordedAudio {
  samples: Float32Array;
  sampleRate: number;
  durationMs: number;
}

export function concatFloat32Chunks(chunks: Float32Array[]): Float32Array;
export function encodeWavPreview(samples: Float32Array, sampleRate: number): Blob;
export function formatDuration(durationMs: number): string; // "0:05"
export function microphoneErrorMessage(error: unknown): string;
```

**Implementation notes:**
- `concatFloat32Chunks` copies all chunks into one buffer.
- `encodeWavPreview` writes a 44-byte RIFF/WAVE header + 16-bit mono PCM (same clamping as Rust) for `<audio>` preview only; the Rust pipeline remains the source of truth.
- `formatDuration` formats `m:ss` with minutes unbounded (e.g. `1:59`, `2:00`).
- `microphoneErrorMessage`: `NotAllowedError` -> permission guidance mentioning macOS System Settings / Windows privacy settings; `NotFoundError` -> `"No microphone was found."`; `NotReadableError` -> `"The microphone is already in use."`; fallback to `error.message` or `"Could not start the microphone."`.

**TDD steps:** add tests for concatenation, WAV header/data/clamping, duration formatting, error mapping -> red -> implement -> green -> commit: `Add voice recorder helpers`.

---

## Task 9 — Add Voice recording UI

**Files:**
- Modify: `app/components/studio/AddVoiceDialog.tsx`
- Modify: `app/components/studio/VoiceLibrary.tsx`
- Modify: `app/components/TtsStudio.tsx`

**Behavior:**
- Add a two-option mode switch in the dialog: **Upload file** / **Record voice**. Keep the existing upload flow unchanged when Upload file is selected.
- Record mode:
  - Name input stays shared.
  - **Start recording** button requests microphone via `navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } })`.
  - Capture mono Float32 PCM with `AudioContext` + `MediaStreamAudioSourceNode` + `ScriptProcessorNode` (buffer size 4096), connected through a zero-gain node to `destination` to avoid feedback.
  - Show live timer (`formatDuration`), pulsing recording indicator, and **Stop recording** button. Auto-stop at 120 seconds.
  - On stop, release microphone tracks and audio context, concatenate chunks, require >= 0.5 seconds, build preview URL from `encodeWavPreview`, show `<audio controls src={previewUrl}>` plus **Record again** / **Discard** control.
  - Saving sends `onSubmitRecording(voiceName, { samples, sampleRate, durationMs })` to `TtsStudio`.
  - Disable Save while requesting/recording/saving or when name/recording is missing. Disable mode switch while recording or saving.
  - On dialog close/unmount, stop any active recording, stop media tracks, close `AudioContext`, revoke preview URL.
  - Show microphone permission/recording errors inline (same alert style as submit errors).
- `TtsStudio`:
  - Add `handleSaveRecording(name: string, audio: RecordedAudio): Promise<string | null>`: set `isUploading`, call `addRecordedVoice(name, audio.samples, audio.sampleRate)`, refresh library, select new voice, clear name/path, set notice `Saved “<name>” to the kennel.`, return `null`; on error return message and set studio error.
  - Pass `onSubmitRecording={handleSaveRecording}` through `VoiceLibrary` to `AddVoiceDialog`.
- Update dialog copy: "Upload a WAV or MP3 file or record with your microphone." / "Recordings are normalized to 48 kHz WAV before saving." / "Up to 2 minutes." Saving status copy: "Preparing your voice…".
- Keep existing visual language (rounded borders, teal primary button, coral error panel, Phosphor icons).

**Verification:** `pnpm test`, `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm build` (webpack; never Turbopack).

**Commit:** `Add in-app voice recording to Add Voice dialog`.

---

## Task 10 — Plan/docs updates and full verification

**Files:**
- Modify: `PLAN.md` (new Phase 4.7 entry with checked items as work completes; leave cleanup model and Windows on-device mic verification unchecked)
- Modify: `README.md` (brief Add Voice recording note + macOS/Windows microphone permission note)
- Update `.superpowers/sdd/voice-recording/progress.md` ledger (ignored)

**Verification commands:**

```bash
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
pnpm test
pnpm lint
pnpm exec tsc --noEmit
pnpm build          # must show webpack
pnpm tauri build --bundles app
plutil -p src-tauri/target/release/bundle/macos/Yappy.app/Contents/Info.plist | grep -i microphone
codesign -d --entitlements :- src-tauri/target/release/bundle/macos/Yappy.app
```

**Final notes:**
- Real microphone capture and the macOS/Windows OS permission prompts still need manual on-device smoke testing; document as pending if not performed.
- The real cleanup/noise-suppression model is intentionally not implemented; only the pipeline stage seam is in place.
- Commit: `Document voice recording pipeline and update plan`.

---

## Risks / follow-ups

- `ScriptProcessorNode` is deprecated but broadly available in WKWebView and WebView2; migrate to `AudioWorklet` if a platform shows issues.
- MP3 decoding relies on Symphonia's `mp3` feature; keep the fixture test so feature regressions are caught.
- Windows microphone privacy settings can block `getUserMedia` even after WebView2 permission is allowed; surface the error message in the dialog.
- If the cleanup model later requires stereo/float input, adapt `VoiceCleanup` input and `encode_wav_48k_mono`; the rest of the pipeline stays unchanged.
