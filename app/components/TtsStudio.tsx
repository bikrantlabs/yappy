"use client";

import { useEffect, useState } from "react";
import type { SubmitEvent } from "react";
import { GeneratorPanel } from "./studio/GeneratorPanel";
import { GenerationHistory } from "./studio/GenerationHistory";
import { StudioFeedback } from "./studio/StudioFeedback";
import { StudioHeader } from "./studio/StudioHeader";
import { requestJson } from "./studio/request-json";
import type { Generation, PresetVoice, Voice } from "./studio/types";
import { VoiceLibrary } from "./studio/VoiceLibrary";

export default function TtsStudio() {
  const [voices, setVoices] = useState<Voice[]>([]);
  const [presets, setPresets] = useState<PresetVoice[]>([]);
  const [generations, setGenerations] = useState<Generation[]>([]);
  const [selectedVoiceId, setSelectedVoiceId] = useState("");
  const [voiceName, setVoiceName] = useState("");
  const [voiceFile, setVoiceFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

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
      setNotice(`Saved “${result.voice.name}” for future sessions.`);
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
      setNotice("Audio generated and saved to your local history.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not generate audio.");
    } finally {
      setIsGenerating(false);
    }
  }

  const selectedVoiceName = [...voices, ...presets].find((voice) => voice.id === selectedVoiceId)?.name ?? "No voice";

  return (
    <main className="min-h-dvh w-full bg-[#f3f0e9] text-[#1b1a17] transition-colors dark:bg-[#0d0d0c] dark:text-[#f1eee7]">
      <div className="mx-auto max-w-280 px-6 pb-16 pt-7">
        <StudioHeader isGenerating={isGenerating} />
        <div className="grid items-start lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 lg:border-r lg:border-[#e3ded2] lg:pr-8 dark:lg:border-[#2d2b26]">
            <GeneratorPanel
              text={text}
              isGenerating={isGenerating}
              selectedVoiceName={selectedVoiceName}
              onTextChange={setText}
              onSubmit={handleGenerateSubmit}
            />
            <StudioFeedback error={error} notice={notice} />
            <GenerationHistory generations={generations} />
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
          />
        </div>
      </div>
    </main>
  );
}
