import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock, convertFileSrcMock, listenMock, logClientEventMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  convertFileSrcMock: vi.fn((path: string) => `asset://${path}`),
  listenMock: vi.fn(),
  logClientEventMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
  convertFileSrc: convertFileSrcMock,
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: listenMock,
}));

vi.mock("../../app/components/studio/client-logger", () => ({
  logClientEvent: logClientEventMock,
}));

import {
  addRecordedVoice,
  addVoice,
  copyText,
  deleteGeneration,
  deleteVoice,
  generateSpeech,
  getModelStatus,
  listGenerations,
  listVoices,
  listenModelProgress,
  openLogsFolder,
  pickVoiceFile,
  prepareModel,
  previewVoice,
  resolveAudioUrl,
  saveGeneration,
} from "../../app/components/studio/tauri-bridge";

beforeEach(() => {
  invokeMock.mockReset();
  convertFileSrcMock.mockClear();
  listenMock.mockReset();
  logClientEventMock.mockReset();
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

  it("checks, prepares, and subscribes to voice model status", async () => {
    const status = {
      state: "missing",
      stage: null,
      downloadedBytes: 0,
      totalBytes: 492054522,
      cloningReady: false,
      message: null,
    };
    invokeMock.mockResolvedValueOnce(status);
    await expect(getModelStatus()).resolves.toEqual(status);
    expect(invokeMock).toHaveBeenLastCalledWith("get_model_status");

    invokeMock.mockResolvedValueOnce({ ...status, state: "preparing", stage: "downloading" });
    await expect(prepareModel()).resolves.toMatchObject({
      state: "preparing",
      stage: "downloading",
    });
    expect(invokeMock).toHaveBeenLastCalledWith("prepare_model");

    invokeMock.mockResolvedValueOnce(undefined);
    await openLogsFolder();
    expect(invokeMock).toHaveBeenLastCalledWith("open_logs_folder");

    const unlisten = vi.fn();
    listenMock.mockResolvedValueOnce(unlisten);
    const handler = vi.fn();
    await expect(listenModelProgress(handler)).resolves.toBe(unlisten);
    expect(listenMock).toHaveBeenCalledWith("model-progress", expect.any(Function));
    const listener = listenMock.mock.calls[0][1] as (event: { payload: typeof status }) => void;
    listener({ payload: { ...status, state: "ready" } });
    expect(handler).toHaveBeenCalledWith({ ...status, state: "ready" });
  });

  it("sends recorded voice samples as a raw IPC body with name and sample-rate headers", async () => {
    const samples = new Float32Array([0, 0.5, -0.25]);
    invokeMock.mockResolvedValueOnce({ id: "voice-rec", name: "Evening host", createdAt: 12 });
    await expect(addRecordedVoice("Evening host & friends", samples, 48_000)).resolves.toEqual({
      id: "voice-rec",
      name: "Evening host",
      createdAt: 12,
    });
    expect(invokeMock).toHaveBeenLastCalledWith(
      "add_recorded_voice",
      expect.any(Uint8Array),
      {
        headers: {
          "x-voice-name": encodeURIComponent("Evening host & friends"),
          "x-sample-rate": "48000",
        },
      },
    );
    const payload = invokeMock.mock.calls[0][1] as Uint8Array;
    expect(Array.from(payload)).toEqual(Array.from(new Uint8Array(samples.buffer)));
    expect(payload.byteLength).toBe(samples.byteLength);

    invokeMock.mockRejectedValueOnce({
      code: "invalid_input",
      message: "Record at least 10 seconds of audio.",
    });
    await expect(addRecordedVoice("Short", samples, 48_000)).rejects.toThrow(
      "Record at least 10 seconds of audio.",
    );
    expect(logClientEventMock).toHaveBeenCalledWith(
      "error",
      "frontend_command_failed",
      expect.objectContaining({ command: "add_recorded_voice", error: "Record at least 10 seconds of audio." }),
      "Record at least 10 seconds of audio.",
    );
  });

  it("normalizes command errors into readable Error messages", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "voice_not_found",
      message: "That saved voice could not be found.",
    });
    await expect(deleteVoice("missing")).rejects.toThrow("That saved voice could not be found.");

    invokeMock.mockRejectedValueOnce("The speech engine command failed.");
    await expect(deleteGeneration("missing")).rejects.toThrow("The speech engine command failed.");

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
