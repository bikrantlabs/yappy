import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock, convertFileSrcMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  convertFileSrcMock: vi.fn((path: string) => `asset://${path}`),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
  convertFileSrc: convertFileSrcMock,
}));

import {
  addVoice,
  copyText,
  deleteGeneration,
  deleteVoice,
  generateSpeech,
  listGenerations,
  listVoices,
  pickVoiceFile,
  previewVoice,
  resolveAudioUrl,
  saveGeneration,
} from "../../app/components/studio/tauri-bridge";

beforeEach(() => {
  invokeMock.mockReset();
  convertFileSrcMock.mockClear();
  vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Tauri studio bridge", () => {
  it("loads voices and maps generation rows into playable history entries", async () => {
    const voices = [{ id: "voice-1", name: "Uploaded", createdAt: 1 }];
    const presets = [{ id: "preset:alba", name: "Alba" }];
    invokeMock.mockResolvedValueOnce({ voices, presets });
    await expect(listVoices()).resolves.toEqual({ voices, presets });
    expect(invokeMock).toHaveBeenCalledWith("list_voices");

    invokeMock.mockResolvedValueOnce([
      {
        id: "gen-1",
        text: "Hello",
        voiceId: "preset:alba",
        voiceName: "Alba",
        createdAt: 2,
        audioPath: "/Users/tester/.yappy/outputs/gen-1.wav",
      },
    ]);
    await expect(listGenerations()).resolves.toEqual([
      {
        id: "gen-1",
        text: "Hello",
        voiceId: "preset:alba",
        voiceName: "Alba",
        createdAt: 2,
        audioPath: "/Users/tester/.yappy/outputs/gen-1.wav",
        audioUrl: "",
      },
    ]);
    expect(invokeMock).toHaveBeenLastCalledWith("list_generations");
  });

  it("sends add, delete, preview, generate, and picker commands with expected args", async () => {
    invokeMock.mockResolvedValueOnce("/tmp/reference.wav");
    await expect(pickVoiceFile()).resolves.toBe("/tmp/reference.wav");
    expect(invokeMock).toHaveBeenLastCalledWith("pick_voice_file");

    invokeMock.mockResolvedValueOnce({ id: "voice-1", name: "Mine", createdAt: 10 });
    await expect(addVoice("Mine", "/tmp/reference.wav")).resolves.toEqual({
      id: "voice-1",
      name: "Mine",
      createdAt: 10,
    });
    expect(invokeMock).toHaveBeenLastCalledWith("add_voice", {
      name: "Mine",
      sourcePath: "/tmp/reference.wav",
    });

    invokeMock.mockResolvedValueOnce({ path: "/tmp/preview.wav", cached: false, bytes: 4 });
    await expect(previewVoice("voice-1")).resolves.toEqual({
      path: "/tmp/preview.wav",
      cached: false,
      bytes: 4,
    });
    expect(invokeMock).toHaveBeenLastCalledWith("preview_voice", { voiceId: "voice-1" });

    invokeMock.mockResolvedValueOnce({
      id: "gen-1",
      text: "Hello",
      voiceId: "voice-1",
      voiceName: "Mine",
      createdAt: 11,
      audioPath: "/Users/tester/.yappy/outputs/gen-1.wav",
    });
    await expect(
      generateSpeech({ text: "Hello", voiceId: "voice-1", temperature: 0.7, noiseClamp: 0.5 }),
    ).resolves.toMatchObject({
      id: "gen-1",
      audioPath: "/Users/tester/.yappy/outputs/gen-1.wav",
      audioUrl: "",
    });
    expect(invokeMock).toHaveBeenLastCalledWith("generate", {
      text: "Hello",
      voiceId: "voice-1",
      temperature: 0.7,
      noiseClamp: 0.5,
    });

    invokeMock.mockResolvedValueOnce(undefined);
    await deleteVoice("voice-1");
    expect(invokeMock).toHaveBeenLastCalledWith("delete_voice", { id: "voice-1" });

    invokeMock.mockResolvedValueOnce(undefined);
    await deleteGeneration("gen-1");
    expect(invokeMock).toHaveBeenLastCalledWith("delete_generation", { id: "gen-1" });

    invokeMock.mockResolvedValueOnce("/Users/tester/Downloads/yappy-gen-1.wav");
    await expect(saveGeneration("gen-1")).resolves.toBe("/Users/tester/Downloads/yappy-gen-1.wav");
    expect(invokeMock).toHaveBeenLastCalledWith("save_generation", { id: "gen-1" });

    invokeMock.mockResolvedValueOnce(null);
    await expect(saveGeneration("gen-1")).resolves.toBeNull();

    invokeMock.mockResolvedValueOnce(undefined);
    await copyText("Hello there");
    expect(invokeMock).toHaveBeenLastCalledWith("copy_text", { text: "Hello there" });
  });

  it("normalizes command errors into readable Error messages", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "voice_not_found",
      message: "That saved voice could not be found.",
    });
    await expect(deleteVoice("missing")).rejects.toThrow("That saved voice could not be found.");

    invokeMock.mockRejectedValueOnce("Pocket TTS command failed.");
    await expect(deleteGeneration("missing")).rejects.toThrow("Pocket TTS command failed.");

    invokeMock.mockRejectedValueOnce({ code: "internal" });
    await expect(listVoices()).rejects.toThrow("The request could not be completed.");
  });

  it("resolves audio paths through convertFileSrc when running in Tauri", () => {
    expect(
      resolveAudioUrl({
        id: "gen-1",
        text: "Hello",
        voiceId: "preset:alba",
        voiceName: "Alba",
        createdAt: 2,
        audioPath: "/Users/tester/.yappy/outputs/gen-1.wav",
        audioUrl: "",
      }),
    ).toBe("asset:///Users/tester/.yappy/outputs/gen-1.wav");
    expect(convertFileSrcMock).toHaveBeenCalledWith("/Users/tester/.yappy/outputs/gen-1.wav");

    expect(
      resolveAudioUrl({
        id: "gen-2",
        text: "Hello",
        voiceId: "preset:alba",
        voiceName: "Alba",
        createdAt: 3,
        audioUrl: "/fallback.wav",
      }),
    ).toBe("/fallback.wav");
  });
});
