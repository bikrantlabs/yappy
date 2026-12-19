import { basename, extname } from "node:path";
import { NOISE_CLAMP_LIMITS, TEMPERATURE_LIMITS } from "./settings";
import type { GenerationSettings } from "./settings";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MAX_VOICE_NAME_LENGTH = 80;
export const MAX_TEXT_LENGTH = 50_000;

export type TtsErrorCode =
  | "invalid_input"
  | "upload_too_large"
  | "voice_not_found"
  | "generation_not_found"
  | "pocket_tts_failed";

export class TtsServiceError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: TtsErrorCode,
  ) {
    super(message);
    this.name = "TtsServiceError";
  }
}

const SUPPORTED_AUDIO: Record<string, string[]> = {
  ".wav": ["audio/wav", "audio/x-wav", "audio/wave", "application/octet-stream"],
  ".mp3": ["audio/mpeg", "audio/mp3", "application/octet-stream"],
};

export function validateVoiceUpload(input: {
  name: string;
  fileName: string;
  mimeType: string;
  byteLength: number;
}): { name: string; extension: ".wav" | ".mp3" } {
  if (input.byteLength > MAX_UPLOAD_BYTES) {
    throw new TtsServiceError("Audio files must be 25 MB or smaller.", 413, "upload_too_large");
  }

  if (input.byteLength === 0) {
    throw new TtsServiceError("Choose a non-empty WAV or MP3 audio file.", 400, "invalid_input");
  }

  const extension = extname(input.fileName).toLowerCase();
  if (extension !== ".wav" && extension !== ".mp3") {
    throw new TtsServiceError("Choose a WAV or MP3 file with a matching audio type.", 400, "invalid_input");
  }
  const allowedMimeTypes = SUPPORTED_AUDIO[extension];
  const mimeType = input.mimeType.split(";")[0].trim().toLowerCase();
  if (!allowedMimeTypes || !allowedMimeTypes.includes(mimeType)) {
    throw new TtsServiceError("Choose a WAV or MP3 file with a matching audio type.", 400, "invalid_input");
  }

  const name = input.name.trim() || basename(input.fileName, extension).trim();
  if (!name || name.length > MAX_VOICE_NAME_LENGTH) {
    throw new TtsServiceError("Voice names must be between 1 and 80 characters.", 400, "invalid_input");
  }

  return { name, extension };
}

export function validateGeneration(
  text: string,
  voiceId: string,
  settings: { temperature?: unknown; noiseClamp?: unknown } = {},
): { text: string; voiceId: string } & GenerationSettings {
  const normalizedText = text.trim();
  const normalizedVoiceId = voiceId.trim();

  if (!normalizedText || !normalizedVoiceId) {
    throw new TtsServiceError("Enter text and choose a saved voice.", 400, "invalid_input");
  }

  if (normalizedText.length > MAX_TEXT_LENGTH) {
    throw new TtsServiceError("Text must be 50,000 characters or fewer.", 413, "invalid_input");
  }

  const temperature = settings.temperature ?? TEMPERATURE_LIMITS.default;
  if (
    typeof temperature !== "number" ||
    !Number.isFinite(temperature) ||
    temperature < TEMPERATURE_LIMITS.min ||
    temperature > TEMPERATURE_LIMITS.max
  ) {
    throw new TtsServiceError(
      `Temperature must be between ${TEMPERATURE_LIMITS.min} and ${TEMPERATURE_LIMITS.max}.`,
      400,
      "invalid_input",
    );
  }

  const noiseClamp = settings.noiseClamp ?? NOISE_CLAMP_LIMITS.default;
  if (
    typeof noiseClamp !== "number" ||
    !Number.isFinite(noiseClamp) ||
    noiseClamp < NOISE_CLAMP_LIMITS.min ||
    noiseClamp > NOISE_CLAMP_LIMITS.max
  ) {
    throw new TtsServiceError(
      `Noise clamp must be between ${NOISE_CLAMP_LIMITS.min} and ${NOISE_CLAMP_LIMITS.max}.`,
      400,
      "invalid_input",
    );
  }

  return { text: normalizedText, voiceId: normalizedVoiceId, temperature, noiseClamp };
}
