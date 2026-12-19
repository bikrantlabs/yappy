import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createTtsApi } from "../../lib/tts/api";
import { createTtsService } from "../../lib/tts/service";
import type { PocketTtsRunner } from "../../lib/tts/runner";
import { MAX_UPLOAD_BYTES } from "../../lib/tts/validation";

const temporaryDirectories: string[] = [];
const closeServices: Array<() => void> = [];

function makeTemporaryDirectory() {
  const directory = mkdtempSync(join(tmpdir(), "yappy-api-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

function makeApi() {
  const runCommand: PocketTtsRunner = async (_executable, args) => {
    if (args[0] === "export-voice") {
      writeFileSync(args[2], Buffer.from("safe-tensor"));
      return;
    }
    writeFileSync(args[args.indexOf("--output-path") + 1], Buffer.from("generated-wave"));
  };
  const service = createTtsService({
    dataDir: makeTemporaryDirectory(),
    cliPath: "/test/pocket-tts",
    runCommand,
  });
  closeServices.push(() => service.close());
  return createTtsApi(service);
}

function voiceForm() {
  const form = new FormData();
  form.set("name", "Local voice");
  form.set("file", new File([Buffer.from("reference audio")], "reference.wav", { type: "audio/wav" }));
  return form;
}

afterEach(() => {
  for (const close of closeServices.splice(0)) close();
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("Pocket TTS API handlers", () => {
  it("keeps uploaded voices and generations selectable without exposing filesystem paths", async () => {
    const api = makeApi();
    const upload = await api.postVoice(new Request("http://localhost/api/voices", {
      method: "POST",
      body: voiceForm(),
    }));
    const uploadBody = await upload.json() as { voice: Record<string, unknown> };

    expect(upload.status).toBe(201);
    expect(uploadBody.voice).toMatchObject({ name: "Local voice" });
    expect(uploadBody.voice).not.toHaveProperty("sourcePath");
    expect(uploadBody.voice).not.toHaveProperty("tensorPath");

    const voiceList = await api.getVoices();
    const voiceListBody = await voiceList.json() as { voices: Array<{ id: string; name: string }> };
    expect(voiceListBody.voices).toHaveLength(1);

    const generationResponse = await api.postGeneration(new Request("http://localhost/api/generations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "A saved audio example.", voiceId: voiceListBody.voices[0].id }),
    }));
    const generationBody = await generationResponse.json() as { generation: { id: string; audioUrl: string } };

    expect(generationResponse.status).toBe(201);
    expect(generationBody.generation.audioUrl).toBe(`/api/audio/${generationBody.generation.id}`);
    expect(generationBody.generation).not.toHaveProperty("outputPath");

    const audio = await api.getAudio(generationBody.generation.id);
    expect(audio.status).toBe(200);
    expect(audio.headers.get("content-type")).toBe("audio/wav");
    expect(audio.headers.get("accept-ranges")).toBe("bytes");
    expect(Buffer.from(await audio.arrayBuffer()).toString()).toBe("generated-wave");

    const partialAudio = await api.getAudio(generationBody.generation.id, "bytes=0-6");
    expect(partialAudio.status).toBe(206);
    expect(partialAudio.headers.get("content-range")).toBe("bytes 0-6/14");
    expect(Buffer.from(await partialAudio.arrayBuffer()).toString()).toBe("generat");

    const invalidRange = await api.getAudio(generationBody.generation.id, "bytes=50-60");
    expect(invalidRange.status).toBe(416);
  });

  it("returns clear client errors for malformed requests and unknown audio IDs", async () => {
    const api = makeApi();
    const missingFileForm = new FormData();
    missingFileForm.set("name", "No file");
    const missingFile = await api.postVoice(new Request("http://localhost/api/voices", {
      method: "POST",
      body: missingFileForm,
    }));
    expect(missingFile.status).toBe(400);

    const malformedJson = await api.postGeneration(new Request("http://localhost/api/generations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "not-json",
    }));
    expect(malformedJson.status).toBe(400);

    const unknownVoice = await api.postGeneration(new Request("http://localhost/api/generations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "Hello", voiceId: "missing" }),
    }));
    expect(unknownVoice.status).toBe(404);

    const badTemperature = await api.postGeneration(new Request("http://localhost/api/generations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "Hello", voiceId: "preset:alba", temperature: 5 }),
    }));
    expect(badTemperature.status).toBe(400);

    const badNoiseClamp = await api.postGeneration(new Request("http://localhost/api/generations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "Hello", voiceId: "preset:alba", noiseClamp: -1 }),
    }));
    expect(badNoiseClamp.status).toBe(400);

    const unknownAudio = await api.getAudio("../../etc/passwd");
    expect(unknownAudio.status).toBe(404);
  });

  it("previews voices without saving history and deletes renders", async () => {
    const api = makeApi();
    const generationResponse = await api.postGeneration(new Request("http://localhost/api/generations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "Delete me.", voiceId: "preset:alba" }),
    }));
    const generationBody = await generationResponse.json() as { generation: { id: string } };

    const preview = await api.postVoicePreview(new Request("http://localhost/api/voices/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ voiceId: "preset:alba" }),
    }));
    expect(preview.status).toBe(200);
    expect(preview.headers.get("content-type")).toBe("audio/wav");
    expect(Buffer.from(await preview.arrayBuffer()).toString()).toBe("generated-wave");

    const invalidPreview = await api.postVoicePreview(new Request("http://localhost/api/voices/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    }));
    expect(invalidPreview.status).toBe(400);

    const deleted = await api.deleteGeneration(generationBody.generation.id);
    expect(deleted.status).toBe(204);
    const remaining = await api.getGenerations();
    expect((await remaining.json() as { generations: unknown[] }).generations).toHaveLength(0);
    expect((await api.deleteGeneration("missing")).status).toBe(404);
  });

  it("deletes uploaded voices but refuses preset voices", async () => {
    const api = makeApi();
    const upload = await api.postVoice(new Request("http://localhost/api/voices", {
      method: "POST",
      body: voiceForm(),
    }));
    const uploadBody = await upload.json() as { voice: { id: string } };

    expect((await api.deleteVoice(uploadBody.voice.id)).status).toBe(204);
    const voiceList = await api.getVoices();
    expect((await voiceList.json() as { voices: unknown[] }).voices).toHaveLength(0);
    expect((await api.deleteVoice("preset:alba")).status).toBe(400);
    expect((await api.deleteVoice("missing")).status).toBe(404);
  });

  it("rejects an oversized streaming multipart body even without Content-Length", async () => {
    const api = makeApi();
    const oversizedChunk = new Uint8Array(MAX_UPLOAD_BYTES + 64 * 1024 + 1);
    const requestInit = {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=test-boundary" },
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(oversizedChunk);
          controller.close();
        },
      }),
      duplex: "half",
    } as RequestInit;
    const request = new Request("http://localhost/api/voices", requestInit);

    const response = await api.postVoice(request);
    expect(response.status).toBe(413);
  });
});
