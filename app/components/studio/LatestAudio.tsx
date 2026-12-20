import { DownloadSimple, Pause, Play, Trash } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import type { MouseEvent } from "react";
import { claimAudioPlayback, releaseAudioPlayback } from "./audio-playback";
import { resolveAudioUrl } from "./tauri-bridge";
import type { Generation } from "./types";

interface LatestAudioProps {
  generation: Generation;
  onDelete: (id: string) => Promise<void>;
  onSave: (id: string) => Promise<void>;
}

function formatTime(seconds: number) {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

export function LatestAudio({ generation, onDelete, onSave }: LatestAudioProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);
  const bars = Array.from({ length: 44 }, (_, index) => 20 + ((index * 29 + generation.id.length * 11) % 76));
  const audioUrl = resolveAudioUrl(generation);

  async function togglePlayback() {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
      return;
    }
    claimAudioPlayback(audio);
    await audio.play();
    setIsPlaying(true);
  }

  async function handleDelete() {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      releaseAudioPlayback(audio);
    }
    setIsPlaying(false);
    setIsDeleting(true);
    try {
      await onDelete(generation.id);
    } finally {
      setIsDeleting(false);
    }
  }

  async function handleSave() {
    setIsSaving(true);
    try {
      await onSave(generation.id);
    } finally {
      setIsSaving(false);
    }
  }

  function seek(event: MouseEvent<HTMLDivElement>) {
    const audio = audioRef.current;
    if (!audio) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * (duration || 0);
    setPosition(ratio);
  }

  const progress = duration ? position : 0;

  return (
    <div data-latest-audio className="mt-4 flex items-center gap-3 rounded-[16px] border-2 border-border bg-background p-2.5" aria-label="Latest render audio">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <button type="button" className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-[0_2px_0_0_var(--button-shadow)] transition-[transform,filter,box-shadow] hover:scale-105 hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-px active:shadow-none" onClick={togglePlayback} aria-label={isPlaying ? "Pause latest render" : "Play latest render"}>{isPlaying ? <Pause size={13} weight="fill" /> : <Play size={13} weight="fill" />}</button>
        <span className="w-9 shrink-0 font-mono text-[12px] text-muted-foreground">{formatTime(duration * progress)}</span>
        <div className="flex h-8 min-w-0 flex-1 cursor-pointer items-center justify-between gap-0 overflow-hidden sm:gap-0.5" onClick={seek} aria-label="Seek latest render">
          {bars.map((height, index) => (
            <span key={index} className={`block max-w-[3px] min-w-0 flex-1 rounded-full ${index / bars.length <= progress ? "bg-primary" : "bg-peach-deep/45 dark:bg-muted-foreground/25"}`} style={{ height: `${height}%` }} />
          ))}
        </div>
        <span className="w-9 shrink-0 text-right font-mono text-[12px] text-muted-foreground">{formatTime(duration)}</span>
      </div>
      <button type="button" disabled={isDeleting} className="grid size-10 shrink-0 place-items-center rounded-[13px] border-2 border-border text-muted-foreground transition-colors hover:border-coral hover:bg-coral/10 hover:text-coral focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" onClick={handleDelete} aria-label="Delete latest render"><Trash size={17} weight="regular" /></button>
      <button type="button" disabled={isSaving} className="grid size-10 shrink-0 place-items-center rounded-[13px] border-2 border-border text-muted-foreground transition-colors hover:border-primary hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" onClick={() => void handleSave()} aria-label="Download latest render"><DownloadSimple size={17} weight="regular" /></button>
      <audio
        ref={audioRef}
        className="hidden"
        preload="metadata"
        src={audioUrl}
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || 0)}
        onTimeUpdate={(event) => {
          const audio = event.currentTarget;
          setPosition(audio.duration ? audio.currentTime / audio.duration : 0);
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={(event) => { setIsPlaying(false); releaseAudioPlayback(event.currentTarget); }}
        onEnded={() => { setIsPlaying(false); setPosition(0); if (audioRef.current) releaseAudioPlayback(audioRef.current); }}
      />
    </div>
  );
}
