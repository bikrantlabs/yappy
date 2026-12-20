"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties, SubmitEvent } from "react";
import { X } from "@phosphor-icons/react";
import gsap from "gsap";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { NOISE_CLAMP_LIMITS, TEMPERATURE_LIMITS } from "@/lib/tts/settings";
import { AdvancedControls } from "./studio/AdvancedControls";
import { GeneratorPanel } from "./studio/GeneratorPanel";
import { GenerationHistory } from "./studio/GenerationHistory";
import { ModelSplash } from "./studio/ModelSplash";
import { PawPrint } from "./studio/PetDecor";
import { StudioFeedback } from "./studio/StudioFeedback";
import { StudioHeader } from "./studio/StudioHeader";
import { addVoice, deleteGeneration, deleteVoice, generateSpeech, getModelStatus, isTauri, listGenerations, listVoices, listenModelProgress, openLogsFolder, pickVoiceFile, prepareModel, saveGeneration } from "./studio/tauri-bridge";
import type { ModelStatus } from "./studio/tauri-bridge";
import type { Generation, PresetVoice, Voice } from "./studio/types";
import { VoiceLibrary } from "./studio/VoiceLibrary";

export default function TtsStudio() {
  const studioRef = useRef<HTMLElement>(null);
  const [voices, setVoices] = useState<Voice[]>([]);
  const [presets, setPresets] = useState<PresetVoice[]>([]);
  const [generations, setGenerations] = useState<Generation[]>([]);
  const [latestAudio, setLatestAudio] = useState<Generation | null>(null);
  const [selectedVoiceId, setSelectedVoiceId] = useState("");
  const [voiceName, setVoiceName] = useState("");
  const [voicePath, setVoicePath] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [temperature, setTemperature] = useState(String(TEMPERATURE_LIMITS.default));
  const [noiseClamp, setNoiseClamp] = useState(String(NOISE_CLAMP_LIMITS.default));
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [modelStatus, setModelStatus] = useState<ModelStatus | null>(null);
  const [splashMounted, setSplashMounted] = useState(false);
  const modelReady = modelStatus?.state === "ready";

  useEffect(() => {
    if (!isTauri()) {
      queueMicrotask(() => {
        setModelStatus({ state: "ready", stage: null, downloadedBytes: 0, totalBytes: 0, cloningReady: true, message: null });
      });
      return;
    }
    let active = true;
    let unlisten: (() => void) | undefined;

    function applyStatus(status: ModelStatus) {
      if (!active) return;
      if (status.state !== "ready") setSplashMounted(true);
      setModelStatus(status);
    }

    async function bootModel() {
      try {
        unlisten = await listenModelProgress(applyStatus);
        const status = await getModelStatus();
        if (!active) return;
        applyStatus(status);
        if (status.state !== "ready") {
          // Progress (including fast failures) arrives through model-progress events.
          await prepareModel();
        }
      } catch (requestError) {
        applyStatus({
          state: "error",
          stage: null,
          downloadedBytes: 0,
          totalBytes: 0,
          cloningReady: false,
          message: requestError instanceof Error ? requestError.message : "Could not check the voice model.",
        });
      }
    }

    void bootModel();
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!modelReady) return;
    const timer = window.setTimeout(() => setSplashMounted(false), 540);
    return () => window.clearTimeout(timer);
  }, [modelReady]);

  useEffect(() => {
    const root = studioRef.current;
    if (!root || !modelReady || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const context = gsap.context(() => {
      const entrance = gsap.timeline({ defaults: { ease: "power3.out" } });
      entrance
        .from("[data-studio-header]", { y: 12, opacity: 0, duration: 0.42 })
        .from("[data-studio-main]", { y: 16, opacity: 0, duration: 0.52 }, "-=0.2");
    }, root);

    return () => context.revert();
  }, [modelReady]);

  useEffect(() => {
    if (!notice && !error) return;
    const timer = window.setTimeout(() => {
      setNotice("");
      setError("");
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [notice, error]);

  useEffect(() => {
    if (!latestAudio || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const source = studioRef.current?.querySelector<HTMLElement>("[data-latest-audio]");
    const target = document.querySelector<HTMLElement>("[data-history-trigger]");
    if (!source || !target) return;

    const sourceRect = source.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const chip = document.createElement("div");
    chip.setAttribute("aria-hidden", "true");
    chip.style.cssText =
      "position:fixed;left:0;top:0;z-index:60;display:flex;align-items:center;gap:2px;height:28px;padding:0 10px;border-radius:999px;border:2px solid var(--border);background:var(--card);box-shadow:0 6px 16px rgba(58,33,28,0.18);pointer-events:none;";
    for (let index = 0; index < 5; index += 1) {
      const bar = document.createElement("span");
      bar.style.cssText = `display:block;width:3px;border-radius:999px;background:var(--primary);height:${8 + ((index * 5) % 12)}px;`;
      chip.appendChild(bar);
    }
    document.body.appendChild(chip);

    const chipRect = chip.getBoundingClientRect();
    const startX = sourceRect.left + 24 - chipRect.width / 2;
    const startY = sourceRect.top + sourceRect.height / 2 - chipRect.height / 2;
    const endX = targetRect.left + targetRect.width / 2 - chipRect.width / 2;
    const endY = targetRect.top + targetRect.height / 2 - chipRect.height / 2;
    const midX = (startX + endX) / 2;
    const midY = Math.min(startY, endY) - 48;

    const flight = gsap.timeline({
      defaults: { ease: "power2.inOut" },
      onComplete: () => chip.remove(),
    });
    flight
      .fromTo(chip, { x: startX, y: startY, scale: 0.85, opacity: 0 }, { x: startX, y: startY, scale: 1, opacity: 1, duration: 0.14 })
      .to(chip, { x: midX, y: midY, duration: 0.28 })
      .to(chip, { x: endX, y: endY, scale: 0.45, opacity: 0.9, duration: 0.34 }, ">-0.02")
      .add(() => {
        gsap.fromTo(target, { scale: 1 }, { scale: 1.06, duration: 0.14, yoyo: true, repeat: 1, ease: "power1.out", clearProps: "transform" });
        const icon = target.querySelector<HTMLElement>("[data-history-icon]");
        if (icon) {
          gsap.fromTo(icon, { y: -5, scale: 0.75, rotate: -12 }, { y: 0, scale: 1, rotate: 0, duration: 0.42, ease: "back.out(2.2)", clearProps: "transform" });
        }
      });

    return () => {
      flight.kill();
      chip.remove();
    };
  }, [latestAudio]);

  useEffect(() => {
    const root = studioRef.current;
    if (!root) return;
    const bars = gsap.utils.toArray<HTMLElement>(".render-waveform > span", root);
    if (!isGenerating || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      gsap.set(bars, { clearProps: "transform" });
      return;
    }

    const pulse = gsap.to(bars, {
      scaleY: 0.2,
      duration: 0.46,
      ease: "sine.inOut",
      repeat: -1,
      yoyo: true,
      stagger: { each: 0.028, from: "center" },
    });
    return () => { pulse.kill(); };
  }, [isGenerating]);

  async function refreshLibrary() {
    const [voiceData, generationData] = await Promise.all([listVoices(), listGenerations()]);
    setVoices(voiceData.voices);
    setPresets(voiceData.presets);
    setGenerations(generationData);
    setSelectedVoiceId((current) => current || voiceData.voices[0]?.id || voiceData.presets[0]?.id || "");
  }

  useEffect(() => {
    let active = true;
    Promise.all([listVoices(), listGenerations()])
      .then(([voiceData, generationData]) => {
        if (!active) return;
        setVoices(voiceData.voices);
        setPresets(voiceData.presets);
        setGenerations(generationData);
        setSelectedVoiceId(voiceData.voices[0]?.id ?? voiceData.presets[0]?.id ?? "");
      })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : "Could not load local history.");
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => { active = false; };
  }, []);

  async function handlePickVoiceFile() {
    setError("");
    setNotice("");
    try {
      const path = await pickVoiceFile();
      if (path) {
        setVoicePath(path);
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not open the file picker.");
    }
  }

  async function handleUpload(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!voicePath) {
      setError("Choose a WAV or MP3 reference audio file.");
      return;
    }

    setIsUploading(true);

    try {
      const voice = await addVoice(voiceName, voicePath);
      await refreshLibrary();
      setSelectedVoiceId(voice.id);
      setVoiceName("");
      setVoicePath(null);
      setNotice(`Saved “${voice.name}” to the kennel.`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not save this voice.");
    } finally {
      setIsUploading(false);
    }
  }

  async function handleGenerateSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const temperatureValue = Number(temperature);
    if (
      temperature.trim() === "" ||
      !Number.isFinite(temperatureValue) ||
      temperatureValue < TEMPERATURE_LIMITS.min ||
      temperatureValue > TEMPERATURE_LIMITS.max
    ) {
      setError(`Temperature must be between ${TEMPERATURE_LIMITS.min} and ${TEMPERATURE_LIMITS.max}.`);
      return;
    }
    const noiseClampValue = Number(noiseClamp);
    if (
      noiseClamp.trim() === "" ||
      !Number.isFinite(noiseClampValue) ||
      noiseClampValue < NOISE_CLAMP_LIMITS.min ||
      noiseClampValue > NOISE_CLAMP_LIMITS.max
    ) {
      setError(`Noise clamp must be between ${NOISE_CLAMP_LIMITS.min} and ${NOISE_CLAMP_LIMITS.max}.`);
      return;
    }
    setIsGenerating(true);
    try {
      const generation = await generateSpeech({
        text,
        voiceId: selectedVoiceId,
        temperature: temperatureValue,
        noiseClamp: noiseClampValue,
      });
      setGenerations((current) => [generation, ...current]);
      setLatestAudio(generation);
      setNotice("Audio fetched and saved to your history.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not generate audio.");
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleDeleteVoice(voiceId: string) {
    setError("");
    setNotice("");
    try {
      await deleteVoice(voiceId);
      const remainingVoices = voices.filter((voice) => voice.id !== voiceId);
      setVoices(remainingVoices);
      if (selectedVoiceId === voiceId) {
        setSelectedVoiceId(remainingVoices[0]?.id ?? presets[0]?.id ?? "");
      }
      setNotice("Voice removed from the kennel.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not delete this voice.");
    }
  }

  async function handleDeleteGeneration(id: string) {
    setError("");
    setNotice("");
    try {
      await deleteGeneration(id);
      setGenerations((current) => current.filter((generation) => generation.id !== id));
      setLatestAudio((current) => (current?.id === id ? null : current));
      setNotice("Render dropped from recent history.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not delete this render.");
    }
  }

  async function handleSaveGeneration(id: string) {
    setError("");
    setNotice("");
    try {
      const savedPath = await saveGeneration(id);
      if (savedPath) {
        setNotice("Audio saved to your Mac.");
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not save this render.");
    }
  }

  async function handleRetryModel() {
    setModelStatus((current) => ({
      state: "preparing",
      stage: "downloading",
      downloadedBytes: current?.downloadedBytes ?? 0,
      totalBytes: current?.totalBytes ?? 0,
      cloningReady: current?.cloningReady ?? false,
      message: null,
    }));
    try {
      await prepareModel();
    } catch (requestError) {
      setModelStatus({
        state: "error",
        stage: null,
        downloadedBytes: 0,
        totalBytes: 0,
        cloningReady: false,
        message: requestError instanceof Error ? requestError.message : "Could not retry the voice model download.",
      });
    }
  }

  function handleShowLogs() {
    void openLogsFolder().catch(() => undefined);
  }

  const selectedVoiceName = [...voices, ...presets].find((voice) => voice.id === selectedVoiceId)?.name ?? "No voice";

  return (
    <>
      {modelReady ? (
    <Drawer swipeDirection="right">
      <main id="top" ref={studioRef} className="relative isolate min-h-dvh w-full overflow-x-clip bg-background text-foreground transition-colors">
        <div aria-hidden="true" className="paw-backdrop pointer-events-none absolute inset-0 -z-10 opacity-[0.13] dark:opacity-[0.08]" />
        <div className="mx-auto max-w-280 px-6 pb-16 pt-7">
          <div data-studio-header><StudioHeader generationCount={generations.length} /></div>
          <div data-studio-main className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0">
              <GeneratorPanel
                text={text}
                isLoading={isLoading}
                isGenerating={isGenerating}
                selectedVoiceName={selectedVoiceName}
                latestAudio={latestAudio}
                onTextChange={setText}
                onSubmit={handleGenerateSubmit}
                onDeleteLatest={handleDeleteGeneration}
                onSaveLatest={handleSaveGeneration}
              />
              <AdvancedControls
                temperature={temperature}
                noiseClamp={noiseClamp}
                onTemperatureChange={setTemperature}
                onNoiseClampChange={setNoiseClamp}
              />
              <StudioFeedback error={error} notice={notice} />
            </div>
            <VoiceLibrary
              voices={voices}
              presets={presets}
              selectedVoiceId={selectedVoiceId}
              voiceName={voiceName}
              voicePath={voicePath}
              isLoading={isLoading}
              isUploading={isUploading}
              onSelectedVoiceChange={setSelectedVoiceId}
              onVoiceNameChange={setVoiceName}
              onPickVoiceFile={handlePickVoiceFile}
              onSubmit={handleUpload}
              onDeleteVoice={handleDeleteVoice}
              onPreviewError={(message) => { setNotice(""); setError(message); }}
            />
          </div>
        </div>
      </main>
      <DrawerContent
        className="border-l-2! border-border bg-card text-foreground shadow-[-14px_0_36px_rgba(58,33,28,0.16)]"
        style={{ "--drawer-content-width": "min(560px, 100vw)" } as CSSProperties}
      >
        <DrawerHeader className="border-b-2 border-dashed border-border p-5 pb-4">
          <div className="flex items-center gap-2">
            <PawPrint size={18} className="text-primary" />
            <DrawerTitle className="text-[20px] font-bold tracking-[-0.015em] text-foreground">Recent renders</DrawerTitle>
            <span className="min-w-6 rounded-[9px] border-2 border-border bg-secondary px-1.5 py-0.5 text-center font-mono text-[11px] font-semibold text-muted-foreground">{generations.length}</span>
            <DrawerClose
              render={
                <button
                  type="button"
                  aria-label="Close recent renders"
                  className="ml-auto grid size-9 place-items-center rounded-[12px] border-2 border-border text-muted-foreground transition-colors hover:border-primary hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              <X size={16} weight="bold" aria-hidden="true" />
            </DrawerClose>
          </div>
          <DrawerDescription className="text-[13px] text-muted-foreground">Fetched audio from your recent renders.</DrawerDescription>
        </DrawerHeader>
        <div className="voice-scrollbar min-h-0 flex-1 overflow-y-auto p-5">
          <GenerationHistory
            generations={generations}
            onDelete={handleDeleteGeneration}
            onSave={handleSaveGeneration}
            onError={(message) => { setNotice(""); setError(message); }}
          />
        </div>
      </DrawerContent>
    </Drawer>
      ) : null}
      {splashMounted ? (
        <ModelSplash
          status={modelStatus}
          leaving={modelReady}
          onRetry={() => void handleRetryModel()}
          onShowLogs={handleShowLogs}
        />
      ) : null}
    </>
  );
}
