# Yappy Local Pocket TTS UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a minimal local UI for creating persistent Pocket TTS voice exports, selecting them for generation, and browsing saved audio history.

**Architecture:** Next.js App Router Node.js route handlers call the bundled Pocket TTS executable with argument arrays. A service layer owns SQLite metadata and files under `~/.yappy`; the UI calls JSON/form-data endpoints and only receives opaque IDs and URLs.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Node.js 24 `node:sqlite`, Vitest, bundled `bin/pocket-tts`.

**Spec:** `docs/superpowers/specs/2026-12-19-yappy-local-tts-ui-design.md`

## Global Constraints

- Save database, original voice uploads, reusable `.safetensors`, and generated WAV files under `~/.yappy`, never under the project.
- Keep the first UI intentionally minimal: semantic controls, basic spacing, clear status messages, and no new visual dependency.
- Use Node.js route handlers; never build a shell command string from user input.
- Do not expose absolute filesystem paths or serve files using browser-provided paths.
- Use the existing bundled Pocket TTS CLI; preserve uploaded audio as well as exporting voice tensors.
- Require Node.js 24+ for built-in `node:sqlite`; the workspace currently uses Node.js 24.20.0.
- Keep unrelated existing files, including untracked `app/components/YappyPet.tsx`, untouched.

## Review Focus

- Malicious upload names, MIME/extensions, oversized files, or directory traversal IDs must not escape the data root; cover in Task 1/2 tests.
- Failed `export-voice` must not leave a selectable voice or partial source/tensor files; cover in Task 2 tests.
- Failed `generate` or missing output must not create successful history; cover in Task 2 tests.
- Empty text or an unknown voice ID must be rejected before invoking Pocket TTS; cover in Task 2 tests.
- Restarted app must reload voices and history from SQLite; cover in Task 1/2 persistence tests.

---

### Task 1: SQLite Library and Test Harness

**Files:**
- Modify: `package.json`, `pnpm-lock.yaml`
- Create: `vitest.config.mts`
- Create: `lib/tts/types.ts`
- Create: `lib/tts/database.ts`
- Test: `tests/tts/database.test.ts`

**Interfaces:**
- Produces `VoiceRecord` and `GenerationRecord` types, `openDatabase(dataDir: string)`, and `getDataDirectory()` for later tasks.
- Use tables `voices(id, name, source_path, tensor_path, created_at)` and `generations(id, text, voice_id, voice_name, output_path, created_at)`.
- `getDataDirectory()` resolves the default local data root at `~/.yappy`.

- [x] Add Vitest, align `@types/node` with Node.js 24, and add a `pnpm test` script. Use built-in `node:sqlite` to avoid a native addon.
- [x] Write `tests/tts/database.test.ts` to assert an empty library, insert/list voice records, insert/list generations, and persistence after closing/reopening a temporary SQLite database.
- [x] Run `pnpm test -- tests/tts/database.test.ts`; expected: fail because the database module/API does not exist.
- [x] Implement the typed `node:sqlite` schema and queries in `lib/tts/database.ts`, with voice and generation rows returned newest-first.
- [x] Run the focused test and `pnpm exec tsc --noEmit`; expected: all database tests pass and no type errors.

### Task 2: Safe Voice and Generation Service

**Files:**
- Create: `lib/tts/validation.ts`
- Create: `lib/tts/runner.ts`
- Create: `lib/tts/service.ts`
- Test: `tests/tts/service.test.ts`

**Interfaces:**
- Consumes Task 1 records and `openDatabase(dataDir)`.
- `createTtsService({ dataDir, cliPath, runCommand? })` exposes `listVoices()`, `addVoice({ name, fileName, mimeType, bytes })`, `listGenerations()`, `generate({ text, voiceId })`, and `getGenerationAudioPath(id)`.
- `runCommand(executable: string, args: string[], timeoutMs: number)` uses `execFile` without a shell; tests inject a runner that writes a dummy WAV to the requested output path.
- Add `MAX_UPLOAD_BYTES = 25 * 1024 * 1024`; accept only `.wav` and `.mp3` uploads with matching audio MIME types (including `application/octet-stream` when extension is allowed).

- [x] Write service tests for successful voice import/export, persistence across service recreation, successful generation/history, unsafe filename handling, invalid/oversized upload rejection, unknown voice/empty text rejection, export failure cleanup, and generation failure/no history.
- [x] Run `pnpm test -- tests/tts/service.test.ts`; expected: fail because the service functions do not exist.
- [x] Implement validation, file storage under `voices/<uuid>/source.<ext>` and `voice.safetensors`, export invocation, trusted ID-based lookup, generation under `outputs/<uuid>.wav`, and history insertion only after verified output.
- [x] Configure the CLI path from `POCKET_TTS_BIN`, defaulting to `<repo>/bin/pocket-tts`; pass every argument separately. For generation, try the `.safetensors` voice path supported by the standalone CLI and use the persisted original audio only as a fallback for an explicit tensor-format error.
- [x] Run focused service tests and full `pnpm test`; expected: all behavior tests pass, and temp directories are cleaned up.

### Task 3: API Routes, Minimal UI, and Documentation

**Files:**
- Create: `lib/tts/api.ts`
- Create: `app/api/voices/route.ts`
- Create: `app/api/generations/route.ts`
- Create: `app/api/audio/[id]/route.ts`
- Create: `app/components/TtsStudio.tsx`
- Test: `tests/tts/api.test.ts`
- Modify: `app/page.tsx`, `app/globals.css`, `app/layout.tsx`, `README.md`

**Interfaces:**
- Consumes `createTtsService` and opaque record IDs from Task 2.
- Voice endpoints: `GET /api/voices` lists; `POST /api/voices` accepts multipart `name` and `file` and returns the created voice.
- Generation endpoints: `GET /api/generations` lists; `POST /api/generations` accepts JSON `{ text, voiceId }` and returns the created item.
- Audio endpoint: `GET /api/audio/[id]` serves a database-owned WAV path as `audio/wav` for playback/download, or returns 404 for an unknown ID.

- [x] Write `tests/tts/api.test.ts` for multipart voice upload/listing, generation/history/audio retrieval, malformed requests, and unknown audio IDs; run `pnpm test -- tests/tts/api.test.ts` and verify it fails because the API handlers do not exist.
- [x] Implement testable API handlers in `lib/tts/api.ts` and thin Node.js Route Handlers with proper status codes and JSON errors; audio lookup must only use the ID mapped by SQLite.
- [x] Replace the starter home screen with the minimal semantic form: voice selector, upload/name controls, text area, Generate button, status/error text, and recent generation audio/download entries.
- [x] Update metadata and README with local startup, CLI path override, and `~/.yappy` data layout.
- [x] Run `pnpm test`, `pnpm lint`, `pnpm exec tsc --noEmit`, and `pnpm build`; expected: tests/build pass. Full lint still reports the pre-existing untracked `app/components/YappyPet.tsx` errors; all changed files pass targeted lint.
- [x] Start the dev server and smoke-test the studio page and voice/history GET routes in the browser; upload/generation/playback flow is covered through API/service integration tests using an injected CLI runner. All app-managed files remain outside the repository.
