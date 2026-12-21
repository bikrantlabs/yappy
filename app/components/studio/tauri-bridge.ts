import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { logClientEvent } from "./client-logger";
import type { Generation, PresetVoice, Voice } from "./types";

interface GenerationRow {
  id: string;
  text: string;
  voiceId: string;
  voiceName: string;
  createdAt: number;
  audioPath: string;
}

interface VoiceList {
  voices: Voice[];
  presets: PresetVoice[];
}

export interface PreviewResult {
  path: string;
  cached: boolean;
  bytes: number;
}

export interface GenerateSpeechInput {
  text: string;
  voiceId: string;
  temperature?: number;
  noiseClamp?: number;
}

export type ModelState = "missing" | "preparing" | "ready" | "error";
export type ModelStage = "downloading" | "loading" | "preparing";

export interface ModelStatus {
  state: ModelState;
  stage: ModelStage | null;
  downloadedBytes: number;
  totalBytes: number;
  cloningReady: boolean;
  message: string | null;
}

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function resolveAssetUrl(path: string): string {
  return isTauri() ? convertFileSrc(path) : path;
}

export function resolveAudioUrl(generation: Generation): string {
  if (generation.audioPath) {
    return resolveAssetUrl(generation.audioPath);
  }
  return generation.audioUrl;
}

function toError(error: unknown): Error {
  if (error instanceof Error) {
    return error;
  }
  if (typeof error === "string") {
    return new Error(error);
  }
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") {
      return new Error(message);
    }
  }
  return new Error("The request could not be completed.");
}

async function invokeCommand<T>(
  command: string,
  args?: Record<string, unknown>,
  logFields: Record<string, unknown> = {},
): Promise<T> {
  const startedAt = Date.now();
  logClientEvent("info", "frontend_command_started", { ...logFields, command });
  try {
    const result = args === undefined ? await invoke<T>(command) : await invoke<T>(command, args);
    logClientEvent("info", "frontend_command_succeeded", {
      ...logFields,
      command,
      durationMs: Date.now() - startedAt,
    });
    return result;
  } catch (error) {
    const normalized = toError(error);
    logClientEvent(
      "error",
      "frontend_command_failed",
      {
        ...logFields,
        command,
        durationMs: Date.now() - startedAt,
        error: normalized.message,
      },
      normalized.message,
    );
    throw normalized;
  }
}

function toGeneration(row: GenerationRow): Generation {
  return { ...row, audioUrl: "" };
}

export async function getModelStatus(): Promise<ModelStatus> {
  return invokeCommand<ModelStatus>("get_model_status");
}

export async function prepareModel(): Promise<ModelStatus> {
  return invokeCommand<ModelStatus>("prepare_model");
}

export async function listenModelProgress(handler: (status: ModelStatus) => void): Promise<UnlistenFn> {
  try {
    const unlisten = await listen<ModelStatus>("model-progress", (event) => handler(event.payload));
    logClientEvent("info", "frontend_event_subscribed", { event: "model-progress" });
    return unlisten;
  } catch (error) {
    const normalized = toError(error);
    logClientEvent(
      "error",
      "frontend_event_subscription_failed",
      { event: "model-progress", error: normalized.message },
      normalized.message,
    );
    throw normalized;
  }
}

export async function openLogsFolder(): Promise<void> {
  await invokeCommand("open_logs_folder");
}

export async function listVoices(): Promise<VoiceList> {
  return invokeCommand<VoiceList>("list_voices");
}

export async function listGenerations(): Promise<Generation[]> {
  const rows = await invokeCommand<GenerationRow[]>("list_generations");
  return rows.map(toGeneration);
}

export async function pickVoiceFile(): Promise<string | null> {
  return invokeCommand<string | null>("pick_voice_file");
}

export async function addVoice(name: string, sourcePath: string): Promise<Voice> {
  const sourceFile = sourcePath.split(/[\\/]/).pop() ?? sourcePath;
  return invokeCommand<Voice>("add_voice", { name, sourcePath }, { voiceName: name.trim(), sourceFile });
}

export async function addRecordedVoice(
  name: string,
  samples: Float32Array,
  sampleRate: number,
): Promise<Voice> {
  const startedAt = Date.now();
  const logFields = { voiceName: name.trim(), sampleRate, sampleCount: samples.length };
  logClientEvent("info", "frontend_command_started", { ...logFields, command: "add_recorded_voice" });
  try {
    const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
    const voice = await invoke<Voice>("add_recorded_voice", bytes, {
      headers: {
        "x-voice-name": encodeURIComponent(name),
        "x-sample-rate": String(sampleRate),
      },
    });
    logClientEvent("info", "frontend_command_succeeded", {
      ...logFields,
      command: "add_recorded_voice",
      durationMs: Date.now() - startedAt,
      voiceId: voice.id,
    });
    return voice;
  } catch (error) {
    const normalized = toError(error);
    logClientEvent(
      "error",
      "frontend_command_failed",
      {
        ...logFields,
        command: "add_recorded_voice",
        durationMs: Date.now() - startedAt,
        error: normalized.message,
      },
      normalized.message,
    );
    throw normalized;
  }
}

export async function deleteVoice(id: string): Promise<void> {
  await invokeCommand("delete_voice", { id }, { voiceId: id });
}

export async function previewVoice(voiceId: string): Promise<PreviewResult> {
  return invokeCommand<PreviewResult>("preview_voice", { voiceId }, { voiceId });
}

export async function generateSpeech(input: GenerateSpeechInput): Promise<Generation> {
  const row = await invokeCommand<GenerationRow>(
    "generate",
    {
      text: input.text,
      voiceId: input.voiceId,
      temperature: input.temperature ?? null,
      noiseClamp: input.noiseClamp ?? null,
    },
    {
      voiceId: input.voiceId,
      textLength: input.text.length,
      temperature: input.temperature ?? null,
      noiseClamp: input.noiseClamp ?? null,
    },
  );
  return toGeneration(row);
}

export async function deleteGeneration(id: string): Promise<void> {
  await invokeCommand("delete_generation", { id }, { generationId: id });
}

export async function saveGeneration(id: string): Promise<string | null> {
  return invokeCommand<string | null>("save_generation", { id }, { generationId: id });
}

export async function copyText(text: string): Promise<void> {
  await invokeCommand("copy_text", { text }, { textLength: text.length });
}
