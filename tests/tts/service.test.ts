import { existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTtsService } from "../../lib/tts/service";
import { MAX_UPLOAD_BYTES } from "../../lib/tts/validation";
import { PocketTtsCommandError } from "../../lib/tts/runner";
import type { PocketTtsRunner } from "../../lib/tts/runner";

const temporaryDirectories: string[] = [];
const closeServices: Array<() => void> = [];

function makeTemporaryDirectory() {
  const directory = mkdtempSync(join(tmpdir(), "yappy-service-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

function makeRunner(): PocketTtsRunner {
  return async (_executable, args) => {
    if (args[0] === "export-voice") {
      writeFileSync(args[2], Buffer.from("safe-tensor"));
      return;
    }

    const outputIndex = args.indexOf("--output-path");
    writeFileSync(args[outputIndex + 1], Buffer.from("wave-audio"));
  };
}

function makeService(dataDir = makeTemporaryDirectory(), runCommand = makeRunner()) {
  const service = createTtsService({ dataDir, cliPath: "/test/pocket-tts", runCommand });
  closeServices.push(() => service.close());
  return { dataDir, service };
}

function audioUpload(overrides: Partial<{ name: string; fileName: string; mimeType: string; bytes: Buffer }> = {}) {
  return {
    name: "My reference voice",
    fileName: "voice.wav",
    mimeType: "audio/wav",
    bytes: Buffer.from("reference-audio"),
    ...overrides,
  };
}

afterEach(() => {
  for (const close of closeServices.splice(0)) close();
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
  vi.restoreAllMocks();
});

describe("speech service", () => {
  it("exports and persists a reusable voice while keeping unsafe filenames inside the data root", async () => {
    const { dataDir, service } = makeService();
    const voice = await service.addVoice(audioUpload({ fileName: "../../voice.wav" }));

    expect(voice.name).toBe("My reference voice");
    expect(relative(resolve(dataDir), voice.sourcePath).startsWith("..")).toBe(false);
    expect(existsSync(voice.sourcePath)).toBe(true);
    expect(readFileSync(voice.tensorPath).toString()).toBe("safe-tensor");
    expect(service.listVoices()).toEqual([voice]);

    const reopened = createTtsService({ dataDir, cliPath: "/test/pocket-tts", runCommand: makeRunner() });
    closeServices.push(() => reopened.close());
    expect(reopened.listVoices()).toEqual([voice]);
  });

  it("generates with the selected exported voice and persists a playable history record", async () => {
    const runCommand = vi.fn(makeRunner());
    const { dataDir, service } = makeService(makeTemporaryDirectory(), runCommand);
    const voice = await service.addVoice(audioUpload());

    const generation = await service.generate({ text: "A short test sentence.", voiceId: voice.id });
    const generateCall = runCommand.mock.calls.find((call) => call[1][0] === "generate");

    expect(generateCall?.[1]).toContain(voice.tensorPath);
    expect(generateCall?.[1]).toEqual(expect.arrayContaining(["--temperature", "0.3", "--noise-clamp", "1"]));
    expect(existsSync(generation.outputPath)).toBe(true);
    expect(service.getGenerationAudioPath(generation.id)).toBe(generation.outputPath);
    expect(service.listGenerations()).toEqual([generation]);

    const reopened = createTtsService({ dataDir, cliPath: "/test/pocket-tts", runCommand: makeRunner() });
    closeServices.push(() => reopened.close());
    expect(reopened.listGenerations()).toEqual([generation]);
  });

  it("passes custom temperature and noise clamp to the speech engine and rejects out-of-range values", async () => {
    const runCommand = vi.fn(makeRunner());
    const { service } = makeService(makeTemporaryDirectory(), runCommand);

    await service.generate({ text: "Custom settings.", voiceId: "preset:alba", temperature: 0.7, noiseClamp: 0.5 });
    const generateCall = runCommand.mock.calls.find((call) => call[1][0] === "generate");
    expect(generateCall?.[1]).toEqual(expect.arrayContaining(["--temperature", "0.7", "--noise-clamp", "0.5"]));

    runCommand.mockClear();
    await expect(service.generate({ text: "Too hot", voiceId: "preset:alba", temperature: 2.5 }))
      .rejects.toMatchObject({ status: 400 });
    await expect(service.generate({ text: "Too clamped", voiceId: "preset:alba", noiseClamp: -1 }))
      .rejects.toMatchObject({ status: 400 });
    expect(runCommand).not.toHaveBeenCalled();
  });

  it("generates with built-in preset voices by their names", async () => {
    const runCommand = vi.fn(makeRunner());
    const { service } = makeService(makeTemporaryDirectory(), runCommand);

    const generation = await service.generate({ text: "Hello from a preset voice.", voiceId: "preset:alba" });
    const generateCall = runCommand.mock.calls.find((call) => call[1][0] === "generate");

    expect(generateCall?.[1]).toContain("alba");
    expect(generation.voiceName).toBe("Alba");
  });

  it("falls back to the retained source audio when the CLI rejects a tensor voice", async () => {
    const calls: string[][] = [];
    const runCommand: PocketTtsRunner = async (_executable, args) => {
      if (args[0] === "export-voice") {
        writeFileSync(args[2], Buffer.from("safe-tensor"));
        return;
      }

      calls.push(args);
      const voicePath = args[args.indexOf("--voice") + 1];
      if (voicePath.endsWith(".safetensors")) {
        throw new PocketTtsCommandError("The speech engine command failed.", "Unsupported safetensors voice format.");
      }
      writeFileSync(args[args.indexOf("--output-path") + 1], Buffer.from("wave-audio"));
    };
    const { service } = makeService(makeTemporaryDirectory(), runCommand);
    const voice = await service.addVoice(audioUpload());

    const generation = await service.generate({ text: "Hello", voiceId: voice.id });

    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain(voice.tensorPath);
    expect(calls[1]).toContain(voice.sourcePath);
    expect(existsSync(generation.outputPath)).toBe(true);
  });

  it("does not fall back to source audio when the saved tensor is missing", async () => {
    const runCommand = vi.fn(makeRunner());
    const { service } = makeService(makeTemporaryDirectory(), runCommand);
    const voice = await service.addVoice(audioUpload());
    rmSync(voice.tensorPath);

    await expect(service.generate({ text: "Hello", voiceId: voice.id })).rejects.toThrow();
    expect(runCommand).toHaveBeenCalledTimes(1);
  });

  it("rejects an empty or unknown-voice generation before invoking the speech engine", async () => {
    const runCommand = vi.fn(makeRunner());
    const { service } = makeService(makeTemporaryDirectory(), runCommand);

    await expect(service.generate({ text: "  ", voiceId: "voice-1" })).rejects.toMatchObject({ status: 400 });
    await expect(service.generate({ text: "Hello", voiceId: "missing" })).rejects.toMatchObject({ status: 404 });
    expect(runCommand).not.toHaveBeenCalled();
  });

  it("rejects unsupported, empty, and oversized audio uploads", async () => {
    const { service } = makeService();

    await expect(service.addVoice(audioUpload({ fileName: "voice.txt", mimeType: "text/plain" })))
      .rejects.toMatchObject({ status: 400 });
    await expect(service.addVoice(audioUpload({ fileName: "voice.mp3", mimeType: "audio/wav" })))
      .rejects.toMatchObject({ status: 400 });
    await expect(service.addVoice(audioUpload({ bytes: Buffer.alloc(0) })))
      .rejects.toMatchObject({ status: 400 });
    await expect(service.addVoice(audioUpload({ bytes: Buffer.alloc(MAX_UPLOAD_BYTES + 1) })))
      .rejects.toMatchObject({ status: 413 });
  });

  it("removes partial files and does not create a voice record when export fails", async () => {
    const runCommand: PocketTtsRunner = async (_executable, args) => {
      writeFileSync(args[2], Buffer.from("partial tensor"));
      throw new Error("export failed");
    };
    const { dataDir, service } = makeService(makeTemporaryDirectory(), runCommand);

    await expect(service.addVoice(audioUpload())).rejects.toMatchObject({ status: 502 });
    expect(service.listVoices()).toEqual([]);
    expect(readdirSync(join(dataDir, "voices"))).toEqual([]);
  });

  it("removes partial output and does not add history when generation fails", async () => {
    const runCommand: PocketTtsRunner = async (_executable, args) => {
      if (args[0] === "export-voice") {
        writeFileSync(args[2], Buffer.from("safe-tensor"));
        return;
      }
      const outputPath = args[args.indexOf("--output-path") + 1];
      writeFileSync(outputPath, Buffer.from("partial wav"));
      throw new Error("generation failed");
    };
    const { dataDir, service } = makeService(makeTemporaryDirectory(), runCommand);
    const voice = await service.addVoice(audioUpload());

    await expect(service.generate({ text: "Hello", voiceId: voice.id })).rejects.toMatchObject({ status: 502 });
    expect(service.listGenerations()).toEqual([]);
    expect(readdirSync(join(dataDir, "outputs"))).toEqual([]);
  });

  it("does not add history when the speech engine exits without writing an output file", async () => {
    const runCommand: PocketTtsRunner = async (_executable, args) => {
      if (args[0] === "export-voice") writeFileSync(args[2], Buffer.from("safe-tensor"));
    };
    const { dataDir, service } = makeService(makeTemporaryDirectory(), runCommand);
    const voice = await service.addVoice(audioUpload());

    await expect(service.generate({ text: "Hello", voiceId: voice.id })).rejects.toMatchObject({ status: 502 });
    expect(service.listGenerations()).toEqual([]);
    expect(readdirSync(join(dataDir, "outputs"))).toEqual([]);
  });

  it("previews a voice without saving history and deletes a render with its audio file", async () => {
    const runCommand = vi.fn(makeRunner());
    const { dataDir, service } = makeService(makeTemporaryDirectory(), runCommand);
    const voice = await service.addVoice(audioUpload());

    const preview = await service.previewVoice(voice.id);
    expect(Buffer.from(preview.bytes).toString()).toBe("wave-audio");
    expect(preview.mimeType).toBe("audio/wav");
    expect(preview.cached).toBe(false);
    const cachedPreview = await service.previewVoice(voice.id);
    expect(cachedPreview.cached).toBe(true);
    expect(Buffer.from(cachedPreview.bytes).toString()).toBe("wave-audio");
    expect(service.listGenerations()).toEqual([]);
    expect(readdirSync(join(dataDir, "previews"))).toHaveLength(1);
    expect(existsSync(join(dataDir, "outputs")) ? readdirSync(join(dataDir, "outputs")) : []).toEqual([]);
    expect(runCommand.mock.calls.some((call) => call[1].includes("Hi! I'm My reference voice. This is what I sound like."))).toBe(true);
    expect(runCommand.mock.calls.filter((call) => call[1].includes("Hi! I'm My reference voice. This is what I sound like."))).toHaveLength(1);

    const generation = await service.generate({ text: "Delete me.", voiceId: voice.id });
    service.deleteGeneration(generation.id);
    expect(service.listGenerations()).toEqual([]);
    expect(existsSync(generation.outputPath)).toBe(false);
    expect(() => service.deleteGeneration("missing")).toThrowError(/could not be found/i);
  });

  it("deletes uploaded voices with their files and previews but rejects presets", async () => {
    const { dataDir, service } = makeService();
    const voice = await service.addVoice(audioUpload());
    await service.previewVoice(voice.id);

    service.deleteVoice(voice.id);
    expect(service.listVoices()).toEqual([]);
    expect(readdirSync(join(dataDir, "voices"))).toEqual([]);
    expect(readdirSync(join(dataDir, "previews"))).toEqual([]);
    expect(() => service.deleteVoice("preset:alba")).toThrowError(/Preset voices cannot be deleted/);
    expect(() => service.deleteVoice("missing")).toThrowError(/could not be found/);
  });

  it("rejects history paths that do not resolve from a stored generation ID", () => {
    const { service } = makeService();

    expect(service.getGenerationAudioPath("../../etc/passwd")).toBeUndefined();
  });

  it("refuses to write generated audio through a symlinked outputs directory", async () => {
    const dataDir = makeTemporaryDirectory();
    const outsideDirectory = makeTemporaryDirectory();
    const runCommand = vi.fn(makeRunner());
    const { service } = makeService(dataDir, runCommand);
    const voice = await service.addVoice(audioUpload());
    symlinkSync(outsideDirectory, join(dataDir, "outputs"));

    await expect(service.generate({ text: "Do not write outside.", voiceId: voice.id })).rejects.toThrow();
    expect(runCommand).toHaveBeenCalledTimes(1);
    expect(readdirSync(outsideDirectory)).toEqual([]);
  });

  it("does not serve generated audio when its stored output is a symlink outside the data root", async () => {
    const dataDir = makeTemporaryDirectory();
    const outsideFile = join(makeTemporaryDirectory(), "outside.wav");
    writeFileSync(outsideFile, Buffer.from("private external file"));
    const { service } = makeService(dataDir);
    const voice = await service.addVoice(audioUpload());
    const generation = await service.generate({ text: "A short sentence.", voiceId: voice.id });
    renameSync(generation.outputPath, `${generation.outputPath}.original`);
    symlinkSync(outsideFile, generation.outputPath);

    expect(service.getGenerationAudioPath(generation.id)).toBeUndefined();
  });
});
