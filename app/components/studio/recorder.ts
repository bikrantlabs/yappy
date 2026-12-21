export const MAX_RECORDING_SECONDS = 60;
export const MIN_RECORDING_SECONDS = 10;

export interface RecordedAudio {
  samples: Float32Array;
  sampleRate: number;
  durationMs: number;
}

export function concatFloat32Chunks(chunks: Float32Array[]): Float32Array {
  const totalLength = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const combined = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }
  return combined;
}

export function encodeWavPreview(samples: Float32Array, sampleRate: number): Blob {
  const bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeString = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index];
    const clamped = Number.isFinite(sample) ? Math.min(1, Math.max(-1, sample)) : 0;
    view.setInt16(44 + index * bytesPerSample, Math.round(clamped * 32767), true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export function waveformBars(samples: Float32Array, barCount = 44): number[] {
  const count = Math.max(1, Math.floor(barCount));
  if (samples.length === 0) {
    return Array.from({ length: count }, () => 12);
  }

  const peaks = new Array<number>(count).fill(0);
  const step = samples.length / count;
  for (let bar = 0; bar < count; bar += 1) {
    const start = Math.floor(bar * step);
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((bar + 1) * step)));
    let peak = 0;
    for (let index = start; index < end; index += 1) {
      const value = samples[index];
      if (!Number.isFinite(value)) continue;
      const amplitude = Math.abs(value);
      if (amplitude > peak) peak = amplitude;
    }
    peaks[bar] = peak;
  }

  const maxPeak = Math.max(...peaks);
  const normalizer = maxPeak > 0 ? maxPeak : 1;
  return peaks.map((peak) => Math.round(12 + Math.min(1, Math.max(0, peak / normalizer)) * 88));
}

export function formatDuration(durationMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(durationMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function microphoneErrorMessage(error: unknown): string {
  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name?: unknown }).name)
      : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Microphone access was denied. Allow microphone access for Yappy in macOS System Settings > Privacy & Security > Microphone, or in Windows Settings > Privacy & security > Microphone.";
  }
  if (name === "NotFoundError") {
    return "No microphone was found.";
  }
  if (name === "NotReadableError") {
    return "The microphone is already in use.";
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return "Could not start the microphone.";
}
