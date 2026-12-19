import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { join, resolve, sep } from "node:path";
import { deleteGeneration as deleteGenerationRecord, deleteVoice as deleteVoiceRecord, findGeneration, findVoice, getDataDirectory, insertGeneration, insertVoice, listGenerations, listVoices, openDatabase } from "./database";
import { DEFAULT_TTS_TIMEOUT_MS, getPocketTtsPath, PocketTtsCommandError, runPocketTts } from "./runner";
import type { PocketTtsRunner } from "./runner";
import { DEFAULT_GENERATION_SETTINGS } from "./settings";
import type { GenerationSettings } from "./settings";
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
  deleteVoice(id: string): void;
  previewVoice(voiceId: string): Promise<{ bytes: Uint8Array; mimeType: "audio/wav"; cached: boolean }>;
  listGenerations(): GenerationRecord[];
  generate(input: { text: string; voiceId: string; temperature?: number; noiseClamp?: number }): Promise<GenerationRecord>;
  deleteGeneration(id: string): void;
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
  const previewsDirectory = join(dataDir, "previews");
  const previewPathForVoice = (voiceId: string) =>
    join(previewsDirectory, `${createHash("sha256").update(voiceId).digest("hex")}.wav`);
  const database = openDatabase(dataDir);
  const cliPath = options.cliPath ?? getPocketTtsPath();
  const runCommand = options.runCommand ?? runPocketTts;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TTS_TIMEOUT_MS;

  function requireSynthesizableVoice(voiceId: string): VoiceRecord {
    const voice = findVoice(database, voiceId);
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
    return voice;
  }

  async function synthesize(
    voice: VoiceRecord,
    text: string,
    outputPath: string,
    settings: GenerationSettings = DEFAULT_GENERATION_SETTINGS,
  ) {
    const presetVoice = voice.sourcePath.startsWith("preset:");
    const preferredVoicePath = presetVoice ? voice.sourcePath.slice("preset:".length) : voice.tensorPath;
    const buildArgs = (voicePath: string) => [
      "generate",
      "--text",
      text,
      "--voice",
      voicePath,
      "--temperature",
      String(settings.temperature),
      "--noise-clamp",
      String(settings.noiseClamp),
      "--output-path",
      outputPath,
      "--quiet",
    ];
    try {
      await runCommand(cliPath, buildArgs(preferredVoicePath), timeoutMs);
    } catch (error) {
      if (presetVoice || !isTensorFormatError(error)) throw error;
      rmSync(outputPath, { force: true });
      await runCommand(cliPath, buildArgs(voice.sourcePath), timeoutMs);
    }

    if (!existsSync(outputPath) || statSync(outputPath).size === 0) {
      throw new Error("Speech generation produced no audio file.");
    }
  }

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

    deleteVoice(id) {
      const voice = findVoice(database, id);
      if (!voice) {
        throw new TtsServiceError("That saved voice could not be found.", 404, "voice_not_found");
      }
      if (voice.sourcePath.startsWith("preset:")) {
        throw new TtsServiceError("Preset voices cannot be deleted.", 400, "invalid_input");
      }

      deleteVoiceRecord(database, id);
      const voiceDirectory = resolve(join(voicesDirectory, voice.id));
      if (voiceDirectory.startsWith(resolve(voicesDirectory) + sep)) {
        rmSync(voiceDirectory, { recursive: true, force: true });
      }
      rmSync(previewPathForVoice(id), { force: true });
    },

    async previewVoice(voiceId) {
      const normalizedVoiceId = voiceId.trim();
      if (!normalizedVoiceId) {
        throw new TtsServiceError("Choose a saved voice to preview.", 400, "invalid_input");
      }
      const voice = requireSynthesizableVoice(normalizedVoiceId);
      ensureStorageDirectory(dataDir, previewsDirectory);
      const previewPath = previewPathForVoice(voice.id);
      const cachedStats = existsSync(previewPath) ? lstatSync(previewPath) : undefined;
      if (cachedStats?.isFile() && cachedStats.size > 0) {
        return { bytes: readFileSync(previewPath), mimeType: "audio/wav" as const, cached: true };
      }

      const temporaryPath = join(previewsDirectory, `pending-${randomUUID()}.wav`);
      try {
        await synthesize(voice, `Hi! I'm ${voice.name}. This is what I sound like.`, temporaryPath);
        renameSync(temporaryPath, previewPath);
        return { bytes: readFileSync(previewPath), mimeType: "audio/wav" as const, cached: false };
      } catch {
        throw new TtsServiceError("Voice preview failed. Try again in a moment.", 502, "pocket_tts_failed");
      } finally {
        rmSync(temporaryPath, { force: true });
      }
    },

    listGenerations() {
      return listGenerations(database);
    },

    async generate(input) {
      const validated = validateGeneration(input.text, input.voiceId, {
        temperature: input.temperature,
        noiseClamp: input.noiseClamp,
      });
      const voice = requireSynthesizableVoice(validated.voiceId);

      const id = randomUUID();
      const outputPath = join(outputsDirectory, `${id}.wav`);
      ensureStorageDirectory(dataDir, outputsDirectory);

      try {
        await synthesize(voice, validated.text, outputPath, {
          temperature: validated.temperature,
          noiseClamp: validated.noiseClamp,
        });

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

    deleteGeneration(id) {
      const generation = findGeneration(database, id);
      if (!generation) {
        throw new TtsServiceError("That recent render could not be found.", 404, "generation_not_found");
      }
      deleteGenerationRecord(database, id);
      const audioPath = resolve(generation.outputPath);
      if (audioPath.startsWith(resolve(outputsDirectory) + sep)) {
        rmSync(audioPath, { force: true });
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

// Bump this when TtsService gains methods so a dev-server hot reload does not keep an older cached instance.
const TTS_SERVICE_CONTRACT_VERSION = 4;
const globalForTts = globalThis as typeof globalThis & {
  yappyTtsService?: TtsService;
  yappyTtsServiceContractVersion?: number;
};

export function getTtsService(): TtsService {
  if (
    !globalForTts.yappyTtsService ||
    globalForTts.yappyTtsServiceContractVersion !== TTS_SERVICE_CONTRACT_VERSION
  ) {
    try {
      globalForTts.yappyTtsService?.close();
    } catch {
      // The previous instance may already be closed after a dev-server reload.
    }
    globalForTts.yappyTtsService = createTtsService();
    globalForTts.yappyTtsServiceContractVersion = TTS_SERVICE_CONTRACT_VERSION;
  }
  return globalForTts.yappyTtsService;
}
