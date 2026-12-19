import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { requestJson } from "./request-json";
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

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function resolveAudioUrl(generation: Generation): string {
  if (isTauri() && generation.audioPath) {
    return convertFileSrc(generation.audioPath);
  }
  return generation.audioUrl;
}

export async function listVoices(): Promise<VoiceList> {
  if (!isTauri()) {
    return requestJson<VoiceList>("/api/voices");
  }
  return invoke<VoiceList>("list_voices");
}

export async function listGenerations(): Promise<Generation[]> {
  if (!isTauri()) {
    const data = await requestJson<{ generations: Generation[] }>("/api/generations");
    return data.generations;
  }

  const rows = await invoke<GenerationRow[]>("list_generations");
  return rows.map((row) => ({ ...row, audioUrl: "" }));
}

export function logSpike(message: string): void {
  if (isTauri()) {
    void invoke("spike_log", { message });
  }
}
