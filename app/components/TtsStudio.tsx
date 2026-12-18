"use client";

import { useEffect, useState } from "react";
import type { SubmitEvent } from "react";

interface Voice {
  id: string;
  name: string;
  createdAt: number;
}

type PresetVoice = Pick<Voice, "id" | "name">;

interface Generation {
  id: string;
  text: string;
  voiceId: string;
  voiceName: string;
  createdAt: number;
  audioUrl: string;
}

interface ApiError {
  error?: string;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await response.json() as T & ApiError;
  if (!response.ok) {
    throw new Error(body.error ?? "The request could not be completed.");
  }
  return body;
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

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

    return () => {
      active = false;
    };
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
      const result = await requestJson<{ voice: Voice }>("/api/voices", {
        method: "POST",
        body: formData,
      });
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

  async function handleGenerate(event: SubmitEvent<HTMLFormElement>) {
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

  return (
    <main className="studio-shell">
      <header className="page-header">
        <div>
          <h1>Yappy</h1>
          <p>Pocket TTS · Local voice studio</p>
        </div>
        <span className="local-indicator">Stored on this Mac</span>
      </header>

      <div className="studio-grid">
        <section className="panel" aria-labelledby="generate-heading">
          <h2 id="generate-heading">Generate speech</h2>
          <form className="form-stack" onSubmit={handleGenerate}>
            <label htmlFor="voice-select">Reference voice</label>
            <select
              id="voice-select"
              value={selectedVoiceId}
              onChange={(event) => setSelectedVoiceId(event.currentTarget.value)}
              disabled={voices.length === 0 && presets.length === 0 || isLoading}
              required
            >
              {voices.length > 0 ? (
                <optgroup label="Your uploaded voices">
                  {voices.map((voice) => <option key={voice.id} value={voice.id}>{voice.name}</option>)}
                </optgroup>
              ) : null}
              {presets.length > 0 ? (
                <optgroup label="Preset Voices">
                  {presets.map((voice) => <option key={voice.id} value={voice.id}>{voice.name}</option>)}
                </optgroup>
              ) : null}
              {voices.length === 0 && presets.length === 0 ? <option value="">No voices available</option> : null}
            </select>

            <div className="label-row">
              <label htmlFor="speech-text">Text to speak</label>
              <span>{text.length.toLocaleString()} / 50,000</span>
            </div>
            <textarea
              id="speech-text"
              value={text}
              onChange={(event) => setText(event.currentTarget.value)}
              maxLength={50_000}
              rows={8}
              placeholder="Type or paste the text you want to hear…"
              required
            />

            <button type="submit" disabled={isGenerating || (!voices.length && !presets.length) || !text.trim()}>
              {isGenerating ? "Generating…" : "Generate audio"}
            </button>
          </form>
        </section>

        <section className="panel" aria-labelledby="voices-heading">
          <h2 id="voices-heading">Saved voices</h2>
          {isLoading ? <p className="muted">Loading your local library…</p> : null}
          {!isLoading && voices.length === 0 ? <p className="muted">No saved voices yet. Add a WAV or MP3 sample below.</p> : null}
          {!isLoading && voices.length > 0 ? (
            <ul className="voice-list">
              {voices.map((voice) => (
                <li key={voice.id}>
                  <button
                    type="button"
                    className={voice.id === selectedVoiceId ? "voice-choice is-selected" : "voice-choice"}
                    onClick={() => setSelectedVoiceId(voice.id)}
                    aria-pressed={voice.id === selectedVoiceId}
                  >
                    <span>{voice.name}</span>
                    <small>Added {formatDate(voice.createdAt)}</small>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          <form className="upload-form" onSubmit={handleUpload}>
            <h3>Add a reference voice</h3>
            <label htmlFor="voice-name">Voice name</label>
            <input
              id="voice-name"
              value={voiceName}
              onChange={(event) => setVoiceName(event.currentTarget.value)}
              maxLength={80}
              placeholder="e.g. Narrator"
            />
            <label htmlFor="voice-file">Reference audio</label>
            <input
              id="voice-file"
              type="file"
              accept=".wav,.mp3,audio/wav,audio/mpeg"
              onChange={(event) => setVoiceFile(event.currentTarget.files?.[0] ?? null)}
              required
            />
            <p className="muted">WAV or MP3, up to 25 MB. Original audio and reusable voice data stay in ~/.yappy.</p>
            <button type="submit" className="secondary-button" disabled={isUploading}>
              {isUploading ? "Saving voice…" : "Save voice"}
            </button>
          </form>
        </section>
      </div>

      {error ? <p className="feedback feedback-error" role="alert">{error}</p> : null}
      {notice ? <p className="feedback" role="status">{notice}</p> : null}

      <section className="history-section" aria-labelledby="history-heading">
        <div className="section-heading">
          <div>
            <h2 id="history-heading">Recent generations</h2>
            <p className="muted">Audio files are kept on this device.</p>
          </div>
          <span>{generations.length} saved</span>
        </div>

        {generations.length === 0 ? (
          <p className="empty-history">Generated audio will appear here.</p>
        ) : (
          <ul className="history-list">
            {generations.map((generation) => (
              <li className="history-item" key={generation.id}>
                <div className="history-meta">
                  <strong>{generation.voiceName}</strong>
                  <time dateTime={new Date(generation.createdAt).toISOString()}>{formatDate(generation.createdAt)}</time>
                </div>
                <p>{generation.text.length > 180 ? `${generation.text.slice(0, 180)}…` : generation.text}</p>
                <audio controls preload="metadata" src={generation.audioUrl}>
                  Your browser does not support audio playback.
                </audio>
                <a href={generation.audioUrl} download={`yappy-${generation.id}.wav`}>Download WAV</a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
