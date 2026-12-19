import { CircleNotch, MagnifyingGlass, Microphone, Pause, Play, Trash, Waveform } from "@phosphor-icons/react";
import { Skeleton } from "@/components/ui/skeleton";
import type { SubmitEvent } from "react";
import { useEffect, useRef, useState } from "react";
import { AddVoiceDialog } from "./AddVoiceDialog";
import { claimAudioPlayback, releaseAudioPlayback } from "./audio-playback";
import { PawPrint } from "./PetDecor";
import type { PresetVoice, Voice } from "./types";

interface VoiceLibraryProps {
  voices: Voice[];
  presets: PresetVoice[];
  selectedVoiceId: string;
  voiceName: string;
  voiceFile: File | null;
  isLoading: boolean;
  isUploading: boolean;
  onSelectedVoiceChange: (voiceId: string) => void;
  onVoiceNameChange: (name: string) => void;
  onVoiceFileChange: (file: File | null) => void;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
  onDeleteVoice: (voiceId: string) => Promise<void>;
  onPreviewError: (message: string) => void;
}

interface VoiceRowProps {
  voice: Pick<Voice, "id" | "name">;
  kind: "Uploaded" | "Preset";
  selected: boolean;
  previewing: boolean;
  previewLoading: boolean;
  onSelect: () => void;
  onPreview: () => void;
  onDelete?: () => void;
  deleting?: boolean;
}

function VoiceRow({ voice, kind, selected, previewing, previewLoading, onSelect, onPreview, onDelete, deleting = false }: VoiceRowProps) {
  const showActions = previewing || previewLoading || deleting;
  return (
    <div className={`group relative flex h-13 w-full items-center rounded-[14px] border-2 transition-colors ${selected ? "border-primary bg-secondary shadow-[2px_2px_0_0_var(--sticker-shadow)]" : "border-transparent hover:border-border hover:bg-background"}`}>
      <button type="button" className="grid min-w-0 flex-1 grid-cols-[38px_1fr] items-center gap-3 rounded-[12px] px-3 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset" onClick={onSelect} aria-pressed={selected}>
        {kind === "Uploaded" ? (
          <span className="grid size-9.5 place-items-center rounded-[12px] border border-border bg-peach text-foreground"><Microphone size={18} weight="regular" /></span>
        ) : (
          <span className="grid size-9.5 place-items-center rounded-[12px] border border-primary/20 bg-teal-soft text-teal"><Waveform size={18} weight="regular" /></span>
        )}
        <span className="min-w-0"><strong className="block truncate text-[15px] font-bold text-foreground">{voice.name}</strong><small className="block text-[12px] font-medium text-muted-foreground">{kind}</small></span>
      </button>
      <div className={`mr-2 flex shrink-0 items-center gap-1.5 transition-opacity ${showActions ? "opacity-100" : "opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"}`}>
        {onDelete ? (
          <button
            type="button"
            onClick={onDelete}
            disabled={deleting}
            aria-label={`Delete ${voice.name} voice`}
            className="grid size-8 shrink-0 place-items-center rounded-full border-2 border-border bg-background text-muted-foreground transition-colors hover:border-coral hover:bg-coral/10 hover:text-coral focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {deleting ? <CircleNotch size={14} weight="bold" className="animate-spin" aria-hidden="true" /> : <Trash size={14} weight="regular" aria-hidden="true" />}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onPreview}
          aria-label={previewing ? `Stop ${voice.name} preview` : `Play ${voice.name} preview`}
          className="grid size-8 shrink-0 place-items-center rounded-full border-2 border-border bg-background text-foreground transition-colors hover:border-primary hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {previewLoading ? <CircleNotch size={14} weight="bold" className="animate-spin" aria-hidden="true" /> : previewing ? <Pause size={13} weight="fill" aria-hidden="true" /> : <Play size={13} weight="fill" aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

export function VoiceLibrary({
  voices,
  presets,
  selectedVoiceId,
  voiceName,
  voiceFile,
  isLoading,
  isUploading,
  onSelectedVoiceChange,
  onVoiceNameChange,
  onVoiceFileChange,
  onSubmit,
  onDeleteVoice,
  onPreviewError,
}: VoiceLibraryProps) {
  const [query, setQuery] = useState("");
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [previewUrls] = useState(() => new Map<string, string>());
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewTokenRef = useRef(0);
  const voiceCount = voices.length + presets.length;
  const visibleVoices = voices.filter((voice) => voice.name.toLowerCase().includes(query.toLowerCase()));
  const visiblePresets = presets.filter((voice) => voice.name.toLowerCase().includes(query.toLowerCase()));

  useEffect(() => {
    const urls = previewUrls;
    return () => {
      previewTokenRef.current += 1;
      const audio = previewAudioRef.current;
      previewAudioRef.current = null;
      if (audio) {
        audio.pause();
        releaseAudioPlayback(audio);
      }
      for (const url of urls.values()) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, [previewUrls]);

  async function deleteVoice(voice: Pick<Voice, "id" | "name">) {
    if (previewingId === voice.id || loadingPreviewId === voice.id) {
      const audio = previewAudioRef.current;
      previewAudioRef.current = null;
      previewTokenRef.current += 1;
      if (audio) {
        audio.pause();
        releaseAudioPlayback(audio);
      }
      setPreviewingId(null);
      setLoadingPreviewId(null);
    }
    const cachedUrl = previewUrls.get(voice.id);
    if (cachedUrl) {
      URL.revokeObjectURL(cachedUrl);
      previewUrls.delete(voice.id);
    }
    setDeletingId(voice.id);
    try {
      await onDeleteVoice(voice.id);
    } finally {
      setDeletingId(null);
    }
  }

  async function togglePreview(voice: Pick<Voice, "id" | "name">) {
    const current = previewAudioRef.current;
    if (previewingId === voice.id && current) {
      previewAudioRef.current = null;
      current.pause();
      releaseAudioPlayback(current);
      setPreviewingId(null);
      return;
    }
    if (current) {
      previewAudioRef.current = null;
      current.pause();
      releaseAudioPlayback(current);
    }
    const token = ++previewTokenRef.current;
    setPreviewingId(null);

    let url = previewUrls.get(voice.id);
    if (!url) {
      setLoadingPreviewId(voice.id);
      try {
        const response = await fetch("/api/voices/preview", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ voiceId: voice.id }),
        });
        if (!response.ok) {
          const body = await response.json().catch(() => null) as { error?: string } | null;
          throw new Error(body?.error ?? "Could not preview this voice.");
        }
        url = URL.createObjectURL(await response.blob());
        previewUrls.set(voice.id, url);
      } catch (error) {
        if (token === previewTokenRef.current) {
          setLoadingPreviewId(null);
          onPreviewError(error instanceof Error ? error.message : "Could not preview this voice.");
        }
        return;
      }
      if (token !== previewTokenRef.current) return;
      setLoadingPreviewId(null);
    }

    const audio = new Audio(url);
    previewAudioRef.current = audio;
    const clear = () => {
      if (previewAudioRef.current === audio) {
        previewAudioRef.current = null;
        setPreviewingId(null);
      }
      releaseAudioPlayback(audio);
    };
    audio.addEventListener("ended", clear);
    audio.addEventListener("pause", clear);
    claimAudioPlayback(audio);
    setPreviewingId(voice.id);
    try {
      await audio.play();
    } catch (error) {
      if (previewAudioRef.current === audio) {
        previewAudioRef.current = null;
        setPreviewingId(null);
      }
      releaseAudioPlayback(audio);
      onPreviewError(error instanceof Error ? error.message : "Could not play this voice preview.");
    }
  }

  return (
    <aside className="rounded-[24px] border-2 border-border bg-card p-5 shadow-[0_8px_0_0_var(--sticker-shadow)] lg:sticky lg:top-6" aria-labelledby="voices-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <PawPrint size={16} className="text-primary" />
          <h2 id="voices-heading" className="m-0 whitespace-nowrap text-[19px] font-bold tracking-[-0.015em]">Voice library</h2>
          <span className="min-w-6 rounded-[9px] border-2 border-border bg-secondary px-1.5 py-0.5 text-center font-mono text-[11px] font-semibold text-muted-foreground">{voiceCount}</span>
        </div>
        <AddVoiceDialog
          voiceName={voiceName}
          voiceFile={voiceFile}
          isUploading={isUploading}
          onVoiceNameChange={onVoiceNameChange}
          onVoiceFileChange={onVoiceFileChange}
          onSubmit={onSubmit}
        />
      </div>

      <label className="relative mt-3.5 block">
        <MagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={15} weight="regular" />
        <input
          className="h-11 w-full rounded-[14px] border-2 border-border bg-background px-3 pl-9 text-[14px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder="Search voices"
          autoComplete="off"
        />
      </label>

      {isLoading ? (
        <div className="mt-3 grid h-73 gap-2" aria-label="Loading voices">
          <Skeleton className="h-12 rounded-[14px] bg-secondary" />
          <Skeleton className="h-12 rounded-[14px] bg-secondary" />
          <Skeleton className="h-12 rounded-[14px] bg-secondary" />
        </div>
      ) : null}

      {!isLoading ? (
        <div className="voice-scrollbar mt-3 grid h-73 content-start gap-2 overflow-y-auto pr-2 lg:h-120">
          {visibleVoices.map((voice) => (
            <VoiceRow
              key={voice.id}
              voice={voice}
              kind="Uploaded"
              selected={voice.id === selectedVoiceId}
              previewing={previewingId === voice.id}
              previewLoading={loadingPreviewId === voice.id}
              onSelect={() => onSelectedVoiceChange(voice.id)}
              onPreview={() => void togglePreview(voice)}
              onDelete={() => void deleteVoice(voice)}
              deleting={deletingId === voice.id}
            />
          ))}
          {visiblePresets.map((voice) => (
            <VoiceRow
              key={voice.id}
              voice={voice}
              kind="Preset"
              selected={voice.id === selectedVoiceId}
              previewing={previewingId === voice.id}
              previewLoading={loadingPreviewId === voice.id}
              onSelect={() => onSelectedVoiceChange(voice.id)}
              onPreview={() => void togglePreview(voice)}
            />
          ))}
          {visibleVoices.length + visiblePresets.length === 0 ? <p className="px-3 py-4 text-[14px] text-muted-foreground">No voices match &ldquo;{query}&rdquo;</p> : null}
        </div>
      ) : null}
    </aside>
  );
}
