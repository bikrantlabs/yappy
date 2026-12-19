import { MagnifyingGlass, Microphone, Waveform } from "@phosphor-icons/react";
import { Skeleton } from "@/components/ui/skeleton";
import type { SubmitEvent } from "react";
import { useState } from "react";
import { AddVoiceDialog } from "./AddVoiceDialog";
import { HeartTag, PawPrint } from "./PetDecor";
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
}: VoiceLibraryProps) {
  const [query, setQuery] = useState("");
  const voiceCount = voices.length + presets.length;
  const visibleVoices = voices.filter((voice) => voice.name.toLowerCase().includes(query.toLowerCase()));
  const visiblePresets = presets.filter((voice) => voice.name.toLowerCase().includes(query.toLowerCase()));
  const rowClass = (selected: boolean) =>
    `grid h-13 w-full grid-cols-[38px_1fr_18px] items-center gap-3 rounded-[14px] border-2 px-3 text-left transition-colors ${
      selected
        ? "border-primary bg-secondary shadow-[2px_2px_0_0_var(--sticker-shadow)]"
        : "border-transparent hover:border-border hover:bg-background"
    }`;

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
          {visibleVoices.map((voice) => {
            const selected = voice.id === selectedVoiceId;
            return (
              <button
                type="button"
                key={voice.id}
                className={rowClass(selected)}
                onClick={() => onSelectedVoiceChange(voice.id)}
                aria-pressed={selected}
              >
                <span className="grid size-9.5 place-items-center rounded-[12px] border border-border bg-peach text-foreground"><Microphone size={18} weight="regular" /></span>
                <span className="min-w-0"><strong className="block truncate text-[15px] font-bold text-foreground">{voice.name}</strong><small className="block text-[12px] font-medium text-muted-foreground">Uploaded</small></span>
                <HeartTag size={16} className={selected ? "text-gold" : "text-border"} />
              </button>
            );
          })}
          {visiblePresets.map((voice) => {
            const selected = voice.id === selectedVoiceId;
            return (
              <button
                type="button"
                key={voice.id}
                className={rowClass(selected)}
                onClick={() => onSelectedVoiceChange(voice.id)}
                aria-pressed={selected}
              >
                <span className="grid size-9.5 place-items-center rounded-[12px] border border-primary/20 bg-teal-soft text-teal"><Waveform size={18} weight="regular" /></span>
                <span className="min-w-0"><strong className="block truncate text-[15px] font-bold text-foreground">{voice.name}</strong><small className="block text-[12px] font-medium text-muted-foreground">Preset</small></span>
                <HeartTag size={16} className={selected ? "text-gold" : "text-border"} />
              </button>
            );
          })}
          {visibleVoices.length + visiblePresets.length === 0 ? <p className="px-3 py-4 text-[14px] text-muted-foreground">No voices match &ldquo;{query}&rdquo;</p> : null}
        </div>
      ) : null}
    </aside>
  );
}
