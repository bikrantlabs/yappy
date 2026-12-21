import { ArrowCounterClockwise, CircleNotch, Microphone, Plus, Stop, Trash, UploadSimple } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { SubmitEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { logClientEvent } from "./client-logger";
import { concatFloat32Chunks, encodeWavPreview, formatDuration, MAX_RECORDING_SECONDS, microphoneErrorMessage, MIN_RECORDING_SECONDS, waveformBars } from "./recorder";
import type { RecordedAudio } from "./recorder";
import { WaveformPlayer } from "./WaveformPlayer";

type AddMode = "upload" | "record";
type RecordingState = "idle" | "requesting" | "recording" | "recorded";

interface AddVoiceDialogProps {
  voiceName: string;
  voicePath: string | null;
  isUploading: boolean;
  onVoiceNameChange: (name: string) => void;
  onPickVoiceFile: () => Promise<void>;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => Promise<string | null>;
  onSubmitRecording: (name: string, audio: RecordedAudio) => Promise<string | null>;
}

function fileNameFromPath(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function AddVoiceDialog({
  voiceName,
  voicePath,
  isUploading,
  onVoiceNameChange,
  onPickVoiceFile,
  onSubmit,
  onSubmitRecording,
}: AddVoiceDialogProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<AddMode>("upload");
  const [submitError, setSubmitError] = useState("");
  const [recordingError, setRecordingError] = useState("");
  const [recordingState, setRecordingState] = useState<RecordingState>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [recorded, setRecorded] = useState<RecordedAudio | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const previewBars = useMemo(() => (recorded ? waveformBars(recorded.samples) : []), [recorded]);

  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const chunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef(48_000);
  const startedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const recordingRef = useRef(false);
  const requestingRef = useRef(false);
  const captureTokenRef = useRef(0);

  useEffect(() => {
    return () => {
      captureTokenRef.current += 1;
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      processorRef.current?.disconnect();
      sourceRef.current?.disconnect();
      gainRef.current?.disconnect();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      const context = audioContextRef.current;
      if (context && context.state !== "closed") void context.close().catch(() => undefined);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  function stopCapture() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    processorRef.current?.disconnect();
    sourceRef.current?.disconnect();
    gainRef.current?.disconnect();
    processorRef.current = null;
    sourceRef.current = null;
    gainRef.current = null;
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context && context.state !== "closed") void context.close().catch(() => undefined);
    recordingRef.current = false;
    requestingRef.current = false;
  }

  function clearPreview() {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
    setRecorded(null);
  }

  function resetRecording() {
    captureTokenRef.current += 1;
    stopCapture();
    chunksRef.current = [];
    clearPreview();
    setRecordingState("idle");
    setElapsedMs(0);
    setRecordingError("");
  }

  function finishRecording(autoStopped = false) {
    if (!recordingRef.current) return;
    const sampleRate = sampleRateRef.current;
    stopCapture();
    const allSamples = concatFloat32Chunks(chunksRef.current);
    chunksRef.current = [];
    const maxSamples = Math.round(MAX_RECORDING_SECONDS * sampleRate);
    const samples = allSamples.length > maxSamples ? allSamples.subarray(0, maxSamples) : allSamples;
    const durationMs = (samples.length / sampleRate) * 1000;
    if (samples.length === 0 || durationMs < MIN_RECORDING_SECONDS * 1000) {
      logClientEvent(
        "warn",
        "recording_too_short",
        { durationMs: Math.round(durationMs), minimumSeconds: MIN_RECORDING_SECONDS, autoStopped },
        "Recording was shorter than the minimum length.",
      );
      clearPreview();
      setRecordingState("idle");
      setElapsedMs(0);
      setRecordingError(`Record at least ${MIN_RECORDING_SECONDS} seconds of audio.`);
      return;
    }
    logClientEvent(
      "info",
      autoStopped ? "recording_auto_stopped" : "recording_stopped",
      { durationMs: Math.round(durationMs), sampleRate, sampleCount: samples.length },
    );
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    const url = URL.createObjectURL(encodeWavPreview(samples, sampleRate));
    previewUrlRef.current = url;
    setPreviewUrl(url);
    setRecorded({ samples, sampleRate, durationMs });
    setElapsedMs(durationMs);
    setRecordingState("recorded");
  }

  async function startRecording() {
    if (requestingRef.current || recordingRef.current || isUploading) return;
    const token = ++captureTokenRef.current;
    requestingRef.current = true;
    setRecordingError("");
    setSubmitError("");
    chunksRef.current = [];
    clearPreview();
    setElapsedMs(0);
    setRecordingState("requesting");

    if (!navigator.mediaDevices?.getUserMedia) {
      requestingRef.current = false;
      setRecordingState("idle");
      setRecordingError("Recording is not supported in this environment.");
      logClientEvent("error", "recording_unsupported", { reason: "media_devices_unavailable" });
      return;
    }

    logClientEvent("info", "microphone_permission_requested");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch (error) {
      requestingRef.current = false;
      const errorName =
        error && typeof error === "object" && "name" in error
          ? String((error as { name?: unknown }).name)
          : "unknown";
      logClientEvent("warn", "microphone_permission_failed", { errorName }, microphoneErrorMessage(error));
      if (token === captureTokenRef.current) {
        setRecordingState("idle");
        setRecordingError(microphoneErrorMessage(error));
      }
      return;
    }

    if (token !== captureTokenRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    requestingRef.current = false;
    streamRef.current = stream;
    logClientEvent("info", "microphone_permission_granted");

    try {
      const AudioContextConstructor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextConstructor) {
        throw new Error("Audio recording is not supported in this environment.");
      }
      const context = new AudioContextConstructor();
      audioContextRef.current = context;
      sampleRateRef.current = context.sampleRate;
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(4096, 1, 1);
      const silentGain = context.createGain();
      silentGain.gain.value = 0;
      processor.onaudioprocess = (event) => {
        if (!recordingRef.current) return;
        const input = event.inputBuffer.getChannelData(0);
        chunksRef.current.push(new Float32Array(input));
      };
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(context.destination);
      sourceRef.current = source;
      processorRef.current = processor;
      gainRef.current = silentGain;
      if (context.state === "suspended") {
        await context.resume();
      }
      if (token !== captureTokenRef.current) {
        stopCapture();
        return;
      }
      recordingRef.current = true;
      startedAtRef.current = Date.now();
      setElapsedMs(0);
      setRecordingState("recording");
      logClientEvent("info", "recording_started", { sampleRate: sampleRateRef.current });
      timerRef.current = window.setInterval(() => {
        if (!recordingRef.current) return;
        const elapsed = Date.now() - startedAtRef.current;
        if (elapsed >= MAX_RECORDING_SECONDS * 1000) {
          finishRecording(true);
          return;
        }
        setElapsedMs(elapsed);
      }, 100);
    } catch (error) {
      stopCapture();
      logClientEvent(
        "error",
        "recording_start_failed",
        { errorName: error instanceof Error ? error.name : "unknown" },
        microphoneErrorMessage(error),
      );
      if (token === captureTokenRef.current) {
        setRecordingState("idle");
        setRecordingError(microphoneErrorMessage(error));
      }
    }
  }

  function handleModeChange(nextMode: AddMode) {
    if (mode === nextMode) return;
    if (isUploading || recordingState === "requesting" || recordingState === "recording") return;
    logClientEvent("info", "add_voice_mode_changed", { mode: nextMode });
    setMode(nextMode);
    setSubmitError("");
    setRecordingError("");
    if (nextMode === "upload") {
      resetRecording();
    }
  }

  function handleOpenChange(open: boolean) {
    if (isUploading && !open) return;
    if (!open) {
      resetRecording();
      setSubmitError("");
      setMode("upload");
      logClientEvent("info", "add_voice_dialog_closed");
    } else {
      logClientEvent("info", "add_voice_dialog_opened");
    }
    setIsOpen(open);
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError("");
    setRecordingError("");
    if (mode === "record") {
      if (!recorded || recordingState !== "recorded") return;
      logClientEvent(
        "info",
        "recording_save_requested",
        { voiceName: voiceName.trim(), durationMs: Math.round(recorded.durationMs), sampleRate: recorded.sampleRate },
      );
      const errorMessage = await onSubmitRecording(voiceName, recorded);
      if (errorMessage) {
        setSubmitError(errorMessage);
        return;
      }
      logClientEvent(
        "info",
        "recording_saved",
        { voiceName: voiceName.trim(), durationMs: Math.round(recorded.durationMs) },
      );
      resetRecording();
      setMode("upload");
      setIsOpen(false);
      return;
    }
    const errorMessage = await onSubmit(event);
    if (errorMessage) {
      setSubmitError(errorMessage);
      return;
    }
    setIsOpen(false);
  }

  const isRecordingBusy = recordingState === "requesting" || recordingState === "recording";
  const canSave = mode === "upload" ? Boolean(voicePath) : Boolean(recorded) && recordingState === "recorded";
  const errorMessage = recordingError || submitError;

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button variant="outline" className="h-9 shrink-0 gap-1.5 rounded-[12px] border-2 border-border bg-secondary px-2.5 text-[12px] font-semibold text-secondary-foreground shadow-[0_3px_0_0_var(--sticker-shadow)] hover:border-primary hover:bg-background dark:border-border dark:bg-secondary dark:text-secondary-foreground dark:hover:bg-background" />}>
        <Plus size={16} weight="regular" />
        Add voice
      </DialogTrigger>
      <DialogContent className="w-[calc(100%-2rem)] gap-5 rounded-[26px] border-2 border-border bg-card p-6 text-[15px] text-card-foreground shadow-[0_10px_0_0_var(--sticker-shadow)] sm:max-w-[560px] sm:p-8">
        <DialogHeader className="gap-2 pr-8">
          <DialogTitle className="text-[24px] font-bold leading-tight tracking-[-0.015em]">Add a voice to the kennel</DialogTitle>
          <DialogDescription className="text-[15px] leading-relaxed text-muted-foreground">Upload a WAV or MP3 file or record with your microphone.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-5" onSubmit={handleSubmit} aria-busy={isUploading}>
          <div className="grid grid-cols-2 gap-1.5 rounded-[16px] border-2 border-border bg-secondary/50 p-1.5" role="tablist" aria-label="Add voice method">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "upload"}
              onClick={() => handleModeChange("upload")}
              disabled={isUploading || isRecordingBusy}
              className={`flex h-10 items-center justify-center gap-1.5 rounded-[11px] border-2 px-3 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 ${mode === "upload" ? "border-primary bg-background text-foreground shadow-[0_2px_0_0_var(--sticker-shadow)]" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              <UploadSimple size={15} weight="regular" aria-hidden="true" />
              Upload file
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "record"}
              onClick={() => handleModeChange("record")}
              disabled={isUploading || isRecordingBusy}
              className={`flex h-10 items-center justify-center gap-1.5 rounded-[11px] border-2 px-3 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 ${mode === "record" ? "border-primary bg-background text-foreground shadow-[0_2px_0_0_var(--sticker-shadow)]" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              <Microphone size={15} weight="regular" aria-hidden="true" />
              Record voice
            </button>
          </div>
          <div className="grid gap-2">
            <label className="text-[14px] font-semibold" htmlFor="voice-name">Voice name</label>
            <Input
              id="voice-name"
              className="h-12 rounded-[16px] border-2 border-border bg-background px-4 text-[16px] text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-background"
              value={voiceName}
              onChange={(event) => onVoiceNameChange(event.currentTarget.value)}
              maxLength={80}
              placeholder="e.g. Evening host"
              disabled={isUploading}
            />
          </div>
          {mode === "upload" ? (
            <>
              <div className="grid gap-2">
                <label className="text-[14px] font-semibold" htmlFor="voice-file">Reference audio</label>
                <button
                  type="button"
                  id="voice-file"
                  onClick={() => void onPickVoiceFile()}
                  disabled={isUploading}
                  className="grid min-h-16 w-full grid-cols-[22px_1fr_18px] items-center gap-2.5 rounded-[16px] border-2 border-dashed border-border bg-background px-4 text-left text-[15px] font-medium text-muted-foreground cursor-pointer transition-colors hover:border-primary focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <UploadSimple size={18} weight="regular" aria-hidden="true" />
                  <span className="truncate">{voicePath ? fileNameFromPath(voicePath) : "Choose an audio file"}</span>
                  <Plus size={18} weight="bold" aria-hidden="true" />
                </button>
              </div>
              <p className="m-0 text-[13px] leading-5 text-muted-foreground">Up to 25 MB. WAV or MP3 only.</p>
            </>
          ) : (
            <div className="grid gap-3">
              <div className="grid gap-2">
                <span className="text-[14px] font-semibold">Microphone</span>
                {recordingState === "idle" ? (
                  <button
                    type="button"
                    onClick={() => void startRecording()}
                    disabled={isUploading}
                    className="grid min-h-20 w-full place-items-center gap-2 rounded-[16px] border-2 border-dashed border-border bg-background px-4 py-3 text-[14px] font-semibold text-foreground cursor-pointer transition-colors hover:border-primary focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="grid size-10 place-items-center rounded-full border-2 border-primary/30 bg-teal-soft text-primary">
                      <Microphone size={19} weight="regular" aria-hidden="true" />
                    </span>
                    Start recording
                  </button>
                ) : null}
                {recordingState === "requesting" ? (
                  <div role="status" className="flex min-h-20 items-center justify-center gap-2 rounded-[16px] border-2 border-border bg-secondary/60 px-4 text-[14px] font-semibold text-secondary-foreground">
                    <CircleNotch size={17} weight="bold" className="animate-spin text-primary" aria-hidden="true" />
                    Waiting for microphone permission…
                  </div>
                ) : null}
                {recordingState === "recording" ? (
                  <div className="flex min-h-20 items-center justify-between gap-3 rounded-[16px] border-2 border-coral/50 bg-coral/10 px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="relative flex size-3" aria-hidden="true">
                        <span className="absolute inline-flex size-3 animate-ping rounded-full bg-coral opacity-60" />
                        <span className="relative inline-flex size-3 rounded-full bg-coral" />
                      </span>
                      <div>
                        <p className="m-0 text-[14px] font-bold text-foreground">Recording…</p>
                        <p className="m-0 font-mono text-[13px] text-muted-foreground" aria-live="polite">{formatDuration(elapsedMs)} / {formatDuration(MAX_RECORDING_SECONDS * 1000)}</p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      onClick={() => finishRecording(false)}
                      className="h-10 gap-1.5 rounded-[12px] border-2 border-[#a33a2b] bg-coral px-3.5 text-[13px] font-bold text-white hover:bg-coral/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      <Stop size={14} weight="fill" aria-hidden="true" />
                      Stop recording
                    </Button>
                  </div>
                ) : null}
                {recordingState === "recorded" && recorded && previewUrl ? (
                  <div className="grid gap-3 rounded-[16px] border-2 border-border bg-background p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                        <Microphone size={15} weight="regular" className="text-primary" aria-hidden="true" />
                        Recorded {formatDuration(recorded.durationMs)}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void startRecording()}
                          disabled={isUploading}
                          className="grid size-8 place-items-center rounded-full border-2 border-border bg-background text-foreground transition-colors hover:border-primary hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                          aria-label="Record again"
                          title="Record again"
                        >
                          <ArrowCounterClockwise size={14} weight="bold" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            logClientEvent("info", "recording_discarded");
                            resetRecording();
                          }}
                          disabled={isUploading}
                          className="grid size-8 place-items-center rounded-full border-2 border-border bg-background text-muted-foreground transition-colors hover:border-coral hover:bg-coral/10 hover:text-coral focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                          aria-label="Discard recording"
                          title="Discard recording"
                        >
                          <Trash size={14} weight="regular" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <WaveformPlayer src={previewUrl} bars={previewBars} durationMs={recorded.durationMs} label="Recorded voice" />
                  </div>
                ) : null}
              </div>
              <p className="m-0 text-[13px] leading-5 text-muted-foreground">Minimum: {MIN_RECORDING_SECONDS} seconds · Maximum: 1 minute.</p>
            </div>
          )}
          {isUploading ? (
            <div role="status" className="flex items-center gap-2 rounded-[14px] border-2 border-border bg-secondary/60 px-3 py-2 text-[13px] font-semibold text-secondary-foreground">
              <CircleNotch size={15} weight="bold" className="animate-spin text-primary" aria-hidden="true" />
              Preparing your voice…
            </div>
          ) : null}
          {errorMessage ? (
            <p role="alert" className="m-0 rounded-[14px] border-2 border-coral/40 bg-coral/10 px-3 py-2 text-[13px] font-medium text-foreground">
              {errorMessage}
            </p>
          ) : null}
          <Button type="submit" className="h-13 w-full gap-2 rounded-[16px] border-2 border-[#145f69] bg-[#1d7a86] text-[16px] font-bold text-white transition-colors hover:bg-[#176c77] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:bg-[#145f69] disabled:cursor-not-allowed disabled:border-border disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100" disabled={isUploading || isRecordingBusy || !voiceName.trim() || !canSave}>
            {isUploading ? <CircleNotch size={16} weight="bold" className="animate-spin" aria-hidden="true" /> : null}
            {isUploading ? "Saving voice" : "Save voice"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
