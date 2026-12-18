import { existsSync, lstatSync, mkdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join, resolve, sep } from "node:path";
import { findGeneration, findVoice, getDataDirectory, insertGeneration, insertVoice, listGenerations, listVoices, openDatabase } from "./database";
import { DEFAULT_TTS_TIMEOUT_MS, getPocketTtsPath, PocketTtsCommandError, runPocketTts } from "./runner";
import type { PocketTtsRunner } from "./runner";
import type { GenerationRecord, VoiceRecord } from "./types";
import { TtsServiceError, validateGeneration, validateVoiceUpload } from "./validation";

export interface AddVoiceInput {
  name: string;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface CreateTtsServiceOptions {
  dataDir?: string;
  cliPath?: string;
  runCommand?: PocketTtsRunner;
  timeoutMs?: number;
}

export interface TtsService {
  listVoices(): VoiceRecord[];
  addVoice(input: AddVoiceInput): Promise<VoiceRecord>;
  listGenerations(): GenerationRecord[];
  generate(input: { text: string; voiceId: string }): Promise<GenerationRecord>;
  getGenerationAudioPath(id: string): string | undefined;
  close(): void;
}

function isTensorFormatError(error: unknown): boolean {
  const details = error instanceof PocketTtsCommandError
    ? error.stderr
    : error instanceof Error
      ? error.message
      : "";
  return /not a safetensors file|unsupported[^\n]*safetensors|safetensors[^\n]*unsupported/i.test(details);
}

function ensureStorageDirectory(dataDirectory: string, directory: string): void {
  if (lstatSync(dataDirectory).isSymbolicLink()) {
    throw new Error("Yappy data directory cannot be a symbolic link.");
  }

  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const directoryStats = lstatSync(directory);
  if (!directoryStats.isDirectory() || directoryStats.isSymbolicLink()) {
    throw new Error("Yappy storage directories cannot be symbolic links.");
  }
}

export function createTtsService(options: CreateTtsServiceOptions = {}): TtsService {
  const dataDir = resolve(/* turbopackIgnore: true */ options.dataDir ?? getDataDirectory());
  const voicesDirectory = join(dataDir, "voices");
  const outputsDirectory = join(dataDir, "outputs");
  const database = openDatabase(dataDir);
  const cliPath = options.cliPath ?? getPocketTtsPath();
  const runCommand = options.runCommand ?? runPocketTts;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TTS_TIMEOUT_MS;

  return {
    listVoices() {
      return listVoices(database);
    },

    async addVoice(input) {
      const validated = validateVoiceUpload({
        name: input.name,
        fileName: input.fileName,
        mimeType: input.mimeType,
        byteLength: input.bytes.byteLength,
      });
      const id = randomUUID();
      const voiceDirectory = join(voicesDirectory, id);
      const sourcePath = join(voiceDirectory, `source${validated.extension}`);
      const tensorPath = join(voiceDirectory, "voice.safetensors");

      ensureStorageDirectory(dataDir, voicesDirectory);
      mkdirSync(voiceDirectory, { mode: 0o700 });

      try {
        writeFileSync(sourcePath, input.bytes, { flag: "wx", mode: 0o600 });
        await runCommand(cliPath, ["export-voice", sourcePath, tensorPath, "--quiet"], timeoutMs);
        if (!existsSync(tensorPath) || statSync(tensorPath).size === 0) {
          throw new Error("Voice export did not create an output file.");
        }

        const voice: VoiceRecord = {
          id,
          name: validated.name,
          sourcePath,
          tensorPath,
          createdAt: Date.now(),
        };
        insertVoice(database, voice);
        return voice;
      } catch {
        rmSync(voiceDirectory, { recursive: true, force: true });
        throw new TtsServiceError(
          "Pocket TTS could not prepare this voice. Check that the audio file is readable.",
          502,
          "pocket_tts_failed",
        );
      }
    },

    listGenerations() {
      return listGenerations(database);
    },

    async generate(input) {
      const validated = validateGeneration(input.text, input.voiceId);
      const voice = findVoice(database, validated.voiceId);
      if (!voice) {
        throw new TtsServiceError("That saved voice could not be found.", 404, "voice_not_found");
      }
      const presetVoice = voice.sourcePath.startsWith("preset:");
      const tensorStats = !presetVoice && existsSync(voice.tensorPath) ? lstatSync(voice.tensorPath) : undefined;
      if (!presetVoice && (!tensorStats?.isFile() || tensorStats.size === 0)) {
        throw new TtsServiceError(
          "This saved voice export is missing. Add the reference audio again to restore it.",
          500,
          "pocket_tts_failed",
        );
      }

      const id = randomUUID();
      const outputPath = join(outputsDirectory, `${id}.wav`);
      ensureStorageDirectory(dataDir, outputsDirectory);

      try {
        const preferredVoicePath = presetVoice ? voice.sourcePath.slice("preset:".length) : voice.tensorPath;
        try {
          await runCommand(
            cliPath,
            ["generate", "--text", validated.text, "--voice", preferredVoicePath, "--output-path", outputPath, "--quiet"],
            timeoutMs,
          );
        } catch (error) {
          if (presetVoice || !isTensorFormatError(error)) throw error;
          rmSync(outputPath, { force: true });
          await runCommand(
            cliPath,
            ["generate", "--text", validated.text, "--voice", voice.sourcePath, "--output-path", outputPath, "--quiet"],
            timeoutMs,
          );
        }

        if (!existsSync(outputPath) || statSync(outputPath).size === 0) {
          throw new Error("Speech generation produced no audio file.");
        }

        const generation: GenerationRecord = {
          id,
          text: validated.text,
          voiceId: voice.id,
          voiceName: voice.name,
          outputPath,
          createdAt: Date.now(),
        };
        insertGeneration(database, generation);
        return generation;
      } catch {
        rmSync(outputPath, { force: true });
        throw new TtsServiceError(
          "Speech generation failed. Check the text and try again.",
          502,
          "pocket_tts_failed",
        );
      }
    },

    getGenerationAudioPath(id) {
      const generation = findGeneration(database, id);
      if (!generation) return undefined;

      const audioPath = resolve(generation.outputPath);
      ensureStorageDirectory(dataDir, outputsDirectory);
      const outputRoot = realpathSync(outputsDirectory) + sep;
      if (
        !audioPath.startsWith(resolve(outputsDirectory) + sep) ||
        !existsSync(audioPath) ||
        lstatSync(audioPath).isSymbolicLink()
      ) {
        return undefined;
      }

      const canonicalAudioPath = realpathSync(audioPath);
      if (!canonicalAudioPath.startsWith(outputRoot) || !statSync(canonicalAudioPath).isFile()) {
        return undefined;
      }
      return audioPath;
    },

    close() {
      database.close();
    },
  };
}

const globalForTts = globalThis as typeof globalThis & { yappyTtsService?: TtsService };

export function getTtsService(): TtsService {
  globalForTts.yappyTtsService ??= createTtsService();
  return globalForTts.yappyTtsService;
}
