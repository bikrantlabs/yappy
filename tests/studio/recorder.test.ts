import { describe, expect, it } from "vitest";

import {
  concatFloat32Chunks,
  encodeWavPreview,
  formatDuration,
  MAX_RECORDING_SECONDS,
  microphoneErrorMessage,
  MIN_RECORDING_SECONDS,
  waveformBars,
} from "../../app/components/studio/recorder";

describe("voice recorder helpers", () => {
  it("concatenates float32 chunks in order", () => {
    const combined = concatFloat32Chunks([
      new Float32Array([0.1, 0.2]),
      new Float32Array([]),
      new Float32Array([-0.3]),
    ]);
    expect(Array.from(combined)).toEqual([
      expect.closeTo(0.1),
      expect.closeTo(0.2),
      expect.closeTo(-0.3),
    ]);
    expect(concatFloat32Chunks([]).length).toBe(0);
  });

  it("encodes a mono 16-bit PCM WAV preview with clamping", async () => {
    const blob = encodeWavPreview(new Float32Array([0, 0.5, -0.5, 2, -2]), 48_000);
    expect(blob.type).toBe("audio/wav");
    const buffer = await blob.arrayBuffer();
    const view = new DataView(buffer);
    const text = (offset: number, length: number) =>
      String.fromCharCode(...new Uint8Array(buffer, offset, length));
    expect(buffer.byteLength).toBe(44 + 5 * 2);
    expect(text(0, 4)).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(36 + 10);
    expect(text(8, 4)).toBe("WAVE");
    expect(text(12, 4)).toBe("fmt ");
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(48_000);
    expect(view.getUint32(28, true)).toBe(96_000);
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(16);
    expect(text(36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(10);
    expect(view.getInt16(44, true)).toBe(0);
    expect(view.getInt16(46, true)).toBe(Math.round(0.5 * 32767));
    expect(view.getInt16(48, true)).toBe(Math.round(-0.5 * 32767));
    expect(view.getInt16(50, true)).toBe(32767);
    expect(view.getInt16(52, true)).toBe(-32767);
  });

  it("formats durations as unbounded minutes and seconds", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(5_400)).toBe("0:05");
    expect(formatDuration(119_999)).toBe("1:59");
    expect(formatDuration(120_000)).toBe("2:00");
    expect(formatDuration(-100)).toBe("0:00");
  });

  it("uses a 10 second minimum and 1 minute maximum recording length", () => {
    expect(MIN_RECORDING_SECONDS).toBe(10);
    expect(MAX_RECORDING_SECONDS).toBe(60);
  });

  it("builds normalized waveform bars from recorded samples", () => {
    const samples = new Float32Array([0, 0.25, -0.5, 0.1, 0, 1, -1, 0]);
    const bars = waveformBars(samples, 4);
    expect(bars).toHaveLength(4);
    expect(bars[0]).toBeLessThan(bars[1]);
    expect(bars[2]).toBe(100);
    expect(bars[3]).toBe(100);
    expect(bars.every((height) => height >= 12 && height <= 100)).toBe(true);
    expect(waveformBars(new Float32Array([]), 3)).toEqual([12, 12, 12]);
    expect(waveformBars(new Float32Array([Number.NaN, 0]), 2)).toEqual([12, 12]);
  });

  it("maps microphone failures to helpful messages", () => {
    expect(microphoneErrorMessage({ name: "NotAllowedError" })).toContain(
      "System Settings",
    );
    expect(microphoneErrorMessage({ name: "NotAllowedError" })).toContain(
      "Windows Settings",
    );
    expect(microphoneErrorMessage({ name: "NotFoundError" })).toBe(
      "No microphone was found.",
    );
    expect(microphoneErrorMessage({ name: "NotReadableError" })).toBe(
      "The microphone is already in use.",
    );
    expect(microphoneErrorMessage(new Error("Device busy"))).toBe("Device busy");
    expect(microphoneErrorMessage(null)).toBe("Could not start the microphone.");
  });
});
