import { open, stat } from "node:fs/promises";
import type { TtsService } from "./service";
import { MAX_UPLOAD_BYTES, TtsServiceError } from "./validation";
import { PRESET_VOICES } from "./presets";
import { getAppLogger } from "../logger";

const MAX_MULTIPART_BODY_BYTES = MAX_UPLOAD_BYTES + 64 * 1024;

async function readRequestBodyWithinLimit(request: Request, byteLimit: number): Promise<Uint8Array | undefined> {
  if (!request.body) return new Uint8Array();

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    totalBytes += value.byteLength;
    if (totalBytes > byteLimit) {
      await reader.cancel().catch(() => undefined);
      return undefined;
    }
    chunks.push(value);
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function errorResponse(error: unknown): Response {
  if (error instanceof TtsServiceError) {
    getAppLogger().warn({
      event: "api_request_failed",
      errorCode: error.code,
      status: error.status,
      errorMessage: error.message,
    });
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }

  const details = error instanceof Error ? error : undefined;
  getAppLogger().error({
    event: "api_request_failed",
    errorName: details?.name ?? "unknown",
    errorMessage: details?.message,
    errorStack: details?.stack?.split("\n").slice(0, 6).join(" | "),
    ...(details && "code" in details ? { causeCode: String((details as { code?: unknown }).code) } : {}),
  });
  return Response.json({ error: "The request could not be completed." }, { status: 500 });
}

function publicVoice(voice: ReturnType<TtsService["listVoices"]>[number]) {
  return { id: voice.id, name: voice.name, createdAt: voice.createdAt };
}

function publicGeneration(generation: ReturnType<TtsService["listGenerations"]>[number]) {
  return {
    id: generation.id,
    text: generation.text,
    voiceId: generation.voiceId,
    voiceName: generation.voiceName,
    createdAt: generation.createdAt,
    audioUrl: `/api/audio/${encodeURIComponent(generation.id)}`,
  };
}

export function createTtsApi(service: TtsService) {
  return {
    async getVoices(): Promise<Response> {
      try {
        return Response.json({
          voices: service.listVoices().map(publicVoice),
          presets: PRESET_VOICES.map(({ id, name }) => ({ id, name })),
        });
      } catch (error) {
        return errorResponse(error);
      }
    },

    async postVoice(request: Request): Promise<Response> {
      const contentLength = Number(request.headers.get("content-length"));
      if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_BYTES + 64 * 1024) {
        return Response.json({ error: "Audio files must be 25 MB or smaller." }, { status: 413 });
      }

      let boundedBody: Uint8Array | undefined;
      try {
        boundedBody = await readRequestBodyWithinLimit(request, MAX_MULTIPART_BODY_BYTES);
      } catch {
        return Response.json({ error: "Could not read the uploaded audio file." }, { status: 400 });
      }
      if (!boundedBody) {
        return Response.json({ error: "Audio files must be 25 MB or smaller." }, { status: 413 });
      }

      const requestHeaders = new Headers(request.headers);
      requestHeaders.delete("content-length");
      const boundedBuffer = new ArrayBuffer(boundedBody.byteLength);
      new Uint8Array(boundedBuffer).set(boundedBody);
      let formData: FormData;
      try {
        const boundedRequest = new Request(request.url, {
          method: request.method,
          headers: requestHeaders,
          body: new Blob([boundedBuffer]),
        });
        formData = await boundedRequest.formData();
      } catch {
        return Response.json({ error: "Use multipart form data with a reference audio file." }, { status: 400 });
      }

      const file = formData.get("file");
      if (!(file instanceof File)) {
        return Response.json({ error: "Choose a WAV or MP3 reference audio file." }, { status: 400 });
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        return Response.json({ error: "Audio files must be 25 MB or smaller." }, { status: 413 });
      }

      try {
        const voice = await service.addVoice({
          name: typeof formData.get("name") === "string" ? String(formData.get("name")) : "",
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          bytes: new Uint8Array(await file.arrayBuffer()),
        });
        getAppLogger().info({ event: "voice_saved", voiceId: voice.id });
        return Response.json({ voice: publicVoice(voice) }, { status: 201 });
      } catch (error) {
        return errorResponse(error);
      }
    },

    async deleteVoice(id: string): Promise<Response> {
      try {
        service.deleteVoice(id);
        getAppLogger().info({ event: "voice_deleted", voiceId: id });
        return new Response(null, { status: 204 });
      } catch (error) {
        return errorResponse(error);
      }
    },

    async postVoicePreview(request: Request): Promise<Response> {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
      }
      if (typeof body !== "object" || body === null || typeof (body as { voiceId?: unknown }).voiceId !== "string") {
        return Response.json({ error: "Choose a saved voice to preview." }, { status: 400 });
      }

      const voiceId = (body as { voiceId: string }).voiceId;
      const startedAt = Date.now();
      getAppLogger().info({ event: "voice_preview_requested", voiceId });
      try {
        const preview = await service.previewVoice(voiceId);
        getAppLogger().info({
          event: "voice_preview_served",
          voiceId,
          cached: preview.cached,
          bytes: preview.bytes.byteLength,
          durationMs: Date.now() - startedAt,
        });
        return new Response(new Uint8Array(preview.bytes), {
          status: 200,
          headers: {
            "Content-Type": preview.mimeType,
            "Cache-Control": "no-store",
          },
        });
      } catch (error) {
        getAppLogger().error({
          event: "voice_preview_failed",
          voiceId,
          durationMs: Date.now() - startedAt,
          errorName: error instanceof Error ? error.name : "unknown",
          errorMessage: error instanceof Error ? error.message : String(error),
        });
        return errorResponse(error);
      }
    },

    async getGenerations(): Promise<Response> {
      try {
        return Response.json({ generations: service.listGenerations().map(publicGeneration) });
      } catch (error) {
        return errorResponse(error);
      }
    },

    async deleteGeneration(id: string): Promise<Response> {
      try {
        service.deleteGeneration(id);
        getAppLogger().info({ event: "generation_deleted", generationId: id });
        return new Response(null, { status: 204 });
      } catch (error) {
        return errorResponse(error);
      }
    },

    async postGeneration(request: Request): Promise<Response> {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
      }

      if (
        typeof body !== "object" ||
        body === null ||
        typeof (body as { text?: unknown }).text !== "string" ||
        typeof (body as { voiceId?: unknown }).voiceId !== "string"
      ) {
        return Response.json({ error: "Provide text and a saved voice ID." }, { status: 400 });
      }

      try {
        const generation = await service.generate({
          text: (body as { text: string }).text,
          voiceId: (body as { voiceId: string }).voiceId,
          temperature: (body as { temperature?: number }).temperature,
          noiseClamp: (body as { noiseClamp?: number }).noiseClamp,
        });
        getAppLogger().info({ event: "audio_generated", generationId: generation.id, voiceId: generation.voiceId });
        return Response.json({ generation: publicGeneration(generation) }, { status: 201 });
      } catch (error) {
        return errorResponse(error);
      }
    },

    async getAudio(id: string, rangeHeader?: string | null): Promise<Response> {
      const audioPath = service.getGenerationAudioPath(id);
      if (!audioPath) {
        return Response.json({ error: "Generated audio could not be found." }, { status: 404 });
      }

      try {
        const { size } = await stat(audioPath);
        const rangeMatch = rangeHeader?.match(/^bytes=(\d*)-(\d*)$/);
        if (rangeHeader && !rangeMatch) {
          return new Response(null, {
            status: 416,
            headers: { "Content-Range": `bytes */${size}`, "Accept-Ranges": "bytes" },
          });
        }

        let start = 0;
        let end = size - 1;
        if (rangeMatch) {
          const [, rangeStart, rangeEnd] = rangeMatch;
          if (rangeStart === "" && rangeEnd === "") {
            return new Response(null, {
              status: 416,
              headers: { "Content-Range": `bytes */${size}`, "Accept-Ranges": "bytes" },
            });
          }
          if (rangeStart === "") {
            const suffixLength = Number(rangeEnd);
            if (suffixLength <= 0) {
              return new Response(null, {
                status: 416,
                headers: { "Content-Range": `bytes */${size}`, "Accept-Ranges": "bytes" },
              });
            }
            start = Math.max(0, size - suffixLength);
          } else {
            start = Number(rangeStart);
            end = rangeEnd === "" ? size - 1 : Math.min(Number(rangeEnd), size - 1);
          }

          if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) {
            return new Response(null, {
              status: 416,
              headers: { "Content-Range": `bytes */${size}`, "Accept-Ranges": "bytes" },
            });
          }
        }

        const length = end - start + 1;
        const file = await open(audioPath, "r");
        const audio = Buffer.allocUnsafe(length);
        try {
          await file.read(audio, 0, length, start);
        } finally {
          await file.close();
        }

        return new Response(new Uint8Array(audio), {
          status: rangeMatch ? 206 : 200,
          headers: {
            "Content-Type": "audio/wav",
            "Content-Disposition": 'inline; filename="speech.wav"',
            "Cache-Control": "no-store",
            "Accept-Ranges": "bytes",
            "Content-Length": String(length),
            ...(rangeMatch ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
          },
        });
      } catch {
        return Response.json({ error: "Generated audio could not be read." }, { status: 404 });
      }
    },
  };
}
