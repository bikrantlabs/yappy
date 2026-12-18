# Yappy Local Pocket TTS UI — Design

## Intent

Build a local-only web UI for entering text, managing reference voices, generating speech, and revisiting previous audio. Keep user-owned audio, voice exports, SQLite metadata, and generated WAV files outside the repository in `~/.yappy/` so project operations never mix with personal assets.

## Goals

- Upload and name a reference audio file, convert it to a reusable `.safetensors` voice with `pocket-tts export-voice`, and persist both the original and export.
- Show saved voices after application restart and allow one to be selected for generation.
- Generate audio from text using the selected saved voice through the bundled `bin/pocket-tts` executable.
- Keep a durable generation history with playback/download links.
- Keep all voice files, generated audio, and SQLite data beneath `~/.yappy/`.

## Non-goals

- Cloud accounts, remote hosting, multi-user access, or a hosted database.
- Model training, advanced sampling controls, streaming, or editing audio.
- Managing built-in Pocket TTS voices in the first version; uploaded voices are the library scope.

## User experience

A responsive single page has a text editor, a voice selector/library, an audio upload-and-name flow, and a prominent Generate button. After generation, the new WAV appears in a history list with an audio player and download action. Voice uploads are retained and can be selected on later launches. Keep the visual design intentionally minimal and easy for a designer to restyle later: semantic HTML controls, clear labels, basic spacing, and unembellished loading/error/success states.

```text
Pocket TTS                                      Local library
┌───────────────────────────────┐  ┌─────────────────────────┐
│ Text to speak                 │  │ Saved voices            │
│                               │  │ • Voice name  [selected]│
│                               │  │ • Add reference audio   │
│                               │  └─────────────────────────┘
│ [Generate speech]             │
└───────────────────────────────┘
Recent generations
[Audio player]  text preview  voice name  Download
```

## Approaches considered

1. **Next.js route handlers invoke the bundled CLI (chosen).** The app owns upload validation, SQLite metadata, filesystem persistence, and invocation of `generate`/`export-voice`. It is the smallest fit for this local app and uses the existing executable. Pass fixed argument arrays (never a shell command string), and resolve voice paths from trusted database records.
2. **Run Pocket TTS `serve` and proxy its HTTP API.** The server keeps the model warm between requests, but adds a second process lifecycle and an API integration. The first release can use the existing CLI without managing a daemon.
3. **Run TTS entirely in the browser.** This avoids a server subprocess but is a different runtime and model integration than the bundled binary, so it does not fit the requested project setup.

The user approved the direct CLI approach and asked for persistent reusable voices and SQLite history.

## Architecture and data

- Use Next.js App Router Route Handlers with the Node.js runtime for file, SQLite, and child-process access.
- Use SQLite at `~/.yappy/yappy.sqlite` for voice and generation metadata. Store files separately:
  - `~/.yappy/voices/<voice-id>/source.<extension>`
  - `~/.yappy/voices/<voice-id>/voice.safetensors`
  - `~/.yappy/outputs/<generation-id>.wav`
- Voice records contain an opaque ID, user-facing name, source path, safetensors path, and creation time. Generation records contain an opaque ID, text, voice ID/name snapshot, output path, and creation time.
- On upload, validate file type and size, allocate a UUID directory, persist the source file, invoke `export-voice`, and only insert a voice record after export succeeds. Remove incomplete files on failure.
- On generation, validate text and voice ID, resolve the selected voice from SQLite, invoke `generate` with the saved `.safetensors` path and a unique output path, then record the history item after successful output. Return a URL served by an app route that maps opaque IDs to files under the configured data directory; do not accept arbitrary filesystem paths from the browser.
- Keep the executable path configurable with a server-only environment variable and default it to the repository's `bin/pocket-tts` path. Invoke with `execFile`/argument arrays and useful timeouts/error reporting.
- Run the app locally; no external services or telemetry are introduced.

## Constraints and failure behavior

- The bundled command is Pocket TTS 3.3.0. Its help exposes `export-voice <audio> <export>` and `generate --text`, `--voice`, and `--output-path`; its `serve --default-voice` explicitly accepts `.safetensors`. The upstream Pocket TTS documentation describes exported voice states as reusable and says the standalone binary reads exported voice files. Implementation must verify the bundled `generate --voice` path accepts exported `.safetensors`; if it does not, generation must use the persisted original audio as the supported fallback while retaining the exported reusable tensor.
- File uploads are local data: validate extension/MIME and enforce a bounded maximum size before writing. Use server-generated IDs and storage names rather than trusting supplied filenames.
- A failed export or generation must not leave a selectable voice or a successful history row. Error messages must be useful without exposing absolute home-directory paths or raw internal stack traces.
- All file serving routes must constrain resolved paths to `~/.yappy`.

## UI and API scope

- `GET /api/voices`: list persisted voice metadata.
- `POST /api/voices`: accept a name and reference audio, save it, and export `.safetensors`.
- `GET /api/generations`: list history metadata.
- `POST /api/generations`: accept text and voice ID, generate a WAV, and persist history.
- `GET /api/audio/[id]`: stream/download only a known generated output.
- Main page: voice upload/selection, text input, generation progress/error/success states, and history playback/download.

## Acceptance criteria

- Uploaded voice source and `.safetensors` live outside the repo and survive an app restart; the voice appears in the selector after restart.
- Selecting a saved voice and submitting non-empty text creates a WAV under `~/.yappy/outputs`, creates a history row, and makes playback/download available.
- Invalid or oversized uploads, empty text, unknown voice IDs, CLI failures, and interrupted operations produce clear errors without leaving inconsistent DB records or partial successful artifacts.
- Type checking, lint, production build, and automated behavior tests pass.
