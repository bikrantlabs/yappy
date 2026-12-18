import { MagnifyingGlass, Microphone, Waveform } from "@phosphor-icons/react";
import { Skeleton } from "@/components/ui/skeleton";
import type { SubmitEvent } from "react";
import { useState } from "react";
import { AddVoiceDialog } from "./AddVoiceDialog";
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

  return (
    <aside className="pt-7 lg:pl-8" aria-labelledby="voices-heading">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 id="voices-heading" className="m-0 text-[22px] font-semibold tracking-[-0.015em]">Voice library</h2>
          <span className="min-w-6.5 rounded-[8px] border border-[#e3ded2] px-2 py-0.5 text-center font-mono text-[12px] text-[#7b776c] dark:border-[#2d2b26] dark:text-[#8e897d]">{voiceCount}</span>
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
        <MagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 text-[#7b776c] dark:text-[#8e897d]" size={15} weight="regular" />
        <input
          className="h-10 w-full rounded-[10px] border border-[#e3ded2] bg-[#faf8f4] px-3 pl-8 text-[14px] outline-none transition-colors focus:border-[#1f4fe0] dark:border-white/10 dark:bg-[#10110f] dark:focus:border-[#5b86ff]"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder="Search voices"
          autoComplete="off"
        />
      </label>

      {isLoading ? (
        <div className="mt-3 grid h-73 gap-1.5" aria-label="Loading voices">
          <Skeleton className="h-12 rounded-[12px] bg-[#e3ded2] dark:bg-white/5" />
          <Skeleton className="h-12 rounded-[12px] bg-[#e3ded2] dark:bg-white/5" />
          <Skeleton className="h-12 rounded-[12px] bg-[#e3ded2] dark:bg-white/5" />
        </div>
      ) : null}

      {!isLoading ? (
        <div className="voice-scrollbar mt-3 grid h-73 content-start gap-1.5 overflow-y-auto pr-2 lg:h-120">
          {visibleVoices.map((voice) => (
            <button
              type="button"
              key={voice.id}
              className={`grid h-12 w-full grid-cols-[38px_1fr_16px] items-center gap-3 rounded-[12px] border px-3 text-left transition-colors ${voice.id === selectedVoiceId ? "border-[#1f4fe0] bg-[#faf8f4] dark:border-[#5b86ff] dark:bg-[#1a1a18]" : "border-transparent hover:bg-[#faf8f4] dark:hover:bg-[#151513]"}`}
              onClick={() => onSelectedVoiceChange(voice.id)}
              aria-pressed={voice.id === selectedVoiceId}
            >
              <span className="grid size-9.5 place-items-center rounded-[10px] bg-[#f1ede4] text-[#1b1a17] dark:bg-[#22211d] dark:text-[#f1eee7]"><Microphone size={18} weight="regular" /></span>
              <span className="min-w-0"><strong className="block truncate text-[15px] font-semibold">{voice.name}</strong><small className="block text-[13px] text-[#7b776c] dark:text-[#8e897d]">Uploaded</small></span>
              <span className={`size-4 rounded-full border ${voice.id === selectedVoiceId ? "border-[#1f4fe0] dark:border-[#5b86ff]" : "border-[#e3ded2] dark:border-[#2d2b26]"}`}><span className={`block size-2.5 rounded-full m-[1.5px] ${voice.id === selectedVoiceId ? "bg-[#1f4fe0] dark:bg-[#5b86ff]" : ""}`} /></span>
            </button>
          ))}
          {visiblePresets.map((voice) => (
            <button
              type="button"
              key={voice.id}
              className={`grid h-12 w-full grid-cols-[38px_1fr_16px] items-center gap-3 rounded-[12px] border px-3 text-left transition-colors ${voice.id === selectedVoiceId ? "border-[#1f4fe0] bg-[#faf8f4] dark:border-[#5b86ff] dark:bg-[#1a1a18]" : "border-transparent hover:bg-[#faf8f4] dark:hover:bg-[#151513]"}`}
              onClick={() => onSelectedVoiceChange(voice.id)}
              aria-pressed={voice.id === selectedVoiceId}
            >
              <span className="grid size-9.5 place-items-center rounded-[10px] bg-[#e5ebfc] text-[#1f4fe0] dark:bg-[#1c2540] dark:text-[#5b86ff]"><Waveform size={18} weight="regular" /></span>
              <span className="min-w-0"><strong className="block truncate text-[15px] font-semibold">{voice.name}</strong><small className="block text-[13px] text-[#7b776c] dark:text-[#8e897d]">Preset</small></span>
              <span className={`size-4 rounded-full border ${voice.id === selectedVoiceId ? "border-[#1f4fe0] dark:border-[#5b86ff]" : "border-[#e3ded2] dark:border-[#2d2b26]"}`}><span className={`block size-2.5 rounded-full m-[1.5px] ${voice.id === selectedVoiceId ? "bg-[#1f4fe0] dark:bg-[#5b86ff]" : ""}`} /></span>
            </button>
          ))}
          {visibleVoices.length + visiblePresets.length === 0 ? <p className="px-3 py-4 text-[14px] text-[#7b776c] dark:text-[#8e897d]">No voices match &quot;{query}&quot;</p> : null}
        </div>
      ) : null}
    </aside>
  );
}
