"use client";

import { useEffect, useRef, useState } from "react";
import type { SubmitEvent } from "react";
import gsap from "gsap";
import { GeneratorPanel } from "./studio/GeneratorPanel";
import { GenerationHistory } from "./studio/GenerationHistory";
import { StudioFeedback } from "./studio/StudioFeedback";
import { StudioHeader } from "./studio/StudioHeader";
import { requestJson } from "./studio/request-json";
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
  const [voiceFile, setVoiceFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const root = studioRef.current;
    if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const context = gsap.context(() => {
      const entrance = gsap.timeline({ defaults: { ease: "power3.out" } });
      entrance
        .from("[data-studio-header]", { y: 12, opacity: 0, duration: 0.42 })
        .from("[data-studio-main]", { y: 16, opacity: 0, duration: 0.52 }, "-=0.2");
    }, root);

    return () => context.revert();
  }, []);

  useEffect(() => {
    if (!notice && !error) return;
    const timer = window.setTimeout(() => {
      setNotice("");
      setError("");
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [notice, error]);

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
    const [voiceData, generationData] = await Promise.all([
      requestJson<{ voices: Voice[]; presets: PresetVoice[] }>("/api/voices"),
      requestJson<{ generations: Generation[] }>("/api/generations"),
    ]);
    setVoices(voiceData.voices);
    setPresets(voiceData.presets);
    setGenerations(generationData.generations);
    setSelectedVoiceId((current) => current || voiceData.voices[0]?.id || voiceData.presets[0]?.id || "");
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      requestJson<{ voices: Voice[]; presets: PresetVoice[] }>("/api/voices"),
      requestJson<{ generations: Generation[] }>("/api/generations"),
    ])
      .then(([voiceData, generationData]) => {
        if (!active) return;
        setVoices(voiceData.voices);
        setPresets(voiceData.presets);
        setGenerations(generationData.generations);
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

  async function handleUpload(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!voiceFile) {
      setError("Choose a WAV or MP3 reference audio file.");
      return;
    }

    const form = event.currentTarget;
    const formData = new FormData();
    formData.set("name", voiceName);
    formData.set("file", voiceFile);
    setIsUploading(true);

    try {
      const result = await requestJson<{ voice: Voice }>("/api/voices", { method: "POST", body: formData });
      await refreshLibrary();
      setSelectedVoiceId(result.voice.id);
      setVoiceName("");
      setVoiceFile(null);
      form.reset();
      setNotice(`Saved “${result.voice.name}” to the kennel.`);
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
    setIsGenerating(true);
    try {
      const result = await requestJson<{ generation: Generation }>("/api/generations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, voiceId: selectedVoiceId }),
      });
      setGenerations((current) => [result.generation, ...current]);
      setLatestAudio(result.generation);
      setNotice("Audio fetched and saved to your local history.");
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
      const response = await fetch(`/api/voices/${encodeURIComponent(voiceId)}`, { method: "DELETE" });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(body?.error ?? "Could not delete this voice.");
      }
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
      const response = await fetch(`/api/generations/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(body?.error ?? "Could not delete this render.");
      }
      setGenerations((current) => current.filter((generation) => generation.id !== id));
      setLatestAudio((current) => (current?.id === id ? null : current));
      setNotice("Render dropped from recent history.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not delete this render.");
    }
  }

  const selectedVoiceName = [...voices, ...presets].find((voice) => voice.id === selectedVoiceId)?.name ?? "No voice";

  return (
    <main id="top" ref={studioRef} className="relative isolate min-h-dvh w-full overflow-x-clip bg-background text-foreground transition-colors">
      <div aria-hidden="true" className="paw-backdrop pointer-events-none absolute inset-0 -z-10 opacity-[0.13] dark:opacity-[0.08]" />
      <div className="mx-auto max-w-280 px-6 pb-16 pt-7">
        <div data-studio-header><StudioHeader isLoading={isLoading} isGenerating={isGenerating} /></div>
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
            />
            <StudioFeedback error={error} notice={notice} />
            <GenerationHistory generations={generations} onDelete={handleDeleteGeneration} />
          </div>
          <VoiceLibrary
            voices={voices}
            presets={presets}
            selectedVoiceId={selectedVoiceId}
            voiceName={voiceName}
            voiceFile={voiceFile}
            isLoading={isLoading}
            isUploading={isUploading}
            onSelectedVoiceChange={setSelectedVoiceId}
            onVoiceNameChange={setVoiceName}
            onVoiceFileChange={setVoiceFile}
            onSubmit={handleUpload}
            onDeleteVoice={handleDeleteVoice}
            onPreviewError={(message) => { setNotice(""); setError(message); }}
          />
        </div>
      </div>
    </main>
  );
}
