import { Check, Copy, DownloadSimple, Pause, Play, Trash } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import type { MouseEvent } from "react";
import { claimAudioPlayback, releaseAudioPlayback } from "./audio-playback";
import { DogBedIllustration } from "./PetDecor";
import { formatDate } from "./format";
import { copyText, resolveAudioUrl } from "./tauri-bridge";
import type { Generation } from "./types";

interface GenerationHistoryProps {
  generations: Generation[];
  onDelete: (id: string) => Promise<void>;
  onSave: (id: string) => Promise<void>;
  onError: (message: string) => void;
}

function formatTime(seconds: number) {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

function RenderItem({ generation, onDelete, onSave, onError }: { generation: Generation; onDelete: (id: string) => Promise<void>; onSave: (id: string) => Promise<void>; onError: (message: string) => void }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);
  const bars = Array.from({ length: 32 }, (_, index) => 22 + ((index * 37 + generation.id.length * 9) % 72));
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

  async function copyGenerationText() {
    try {
      await copyText(generation.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (copyError) {
      onError(copyError instanceof Error ? copyError.message : "Could not copy that text.");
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
    <li className={`grid gap-3 rounded-[18px] border-2 border-border bg-card p-4 shadow-[0_5px_0_0_var(--sticker-shadow)] transition-colors ${isPlaying ? "border-primary bg-secondary/60" : ""}`}>
      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-3 text-[15px]">
          <div className="flex min-w-0 items-center gap-1.5">
            <strong className="truncate font-bold">{generation.voiceName}</strong>
            <button type="button" onClick={() => void copyGenerationText()} className="grid size-6 shrink-0 place-items-center rounded-[8px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Copy ${generation.voiceName} text`} title={copied ? "Copied!" : "Copy text"}>{copied ? <Check size={14} weight="bold" aria-hidden="true" /> : <Copy size={14} weight="regular" aria-hidden="true" />}</button>
          </div>
          <time className="shrink-0 font-mono text-[12px] text-muted-foreground" dateTime={new Date(generation.createdAt).toISOString()}>{formatDate(generation.createdAt)}</time>
        </div>
        <p className="mt-1.5 line-clamp-2 text-[14px] text-muted-foreground">{generation.text}</p>
      </div>
      <div className="flex items-center gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-[14px] border border-border bg-background p-2">
          <button type="button" className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-[0_2px_0_0_var(--button-shadow)] transition-[transform,filter,box-shadow] hover:scale-105 hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-px active:shadow-none" onClick={togglePlayback} aria-label={isPlaying ? "Pause" : "Play"}>{isPlaying ? <Pause size={12} weight="fill" /> : <Play size={12} weight="fill" />}</button>
          <span className="hidden w-9 shrink-0 font-mono text-[12px] text-muted-foreground min-[380px]:block">{formatTime(duration * progress)}</span>
          <div className="flex h-7.5 min-w-0 flex-1 cursor-pointer items-center justify-between gap-0 overflow-hidden sm:gap-0.5" onClick={seek} aria-label="Seek audio">
            {bars.map((height, index) => (
              <span key={index} className={`block max-w-[3px] min-w-0 flex-1 rounded-full ${index / bars.length <= progress ? "bg-primary" : "bg-peach-deep/45 dark:bg-muted-foreground/25"}`} style={{ height: `${height}%` }} />
            ))}
          </div>
          <span className="hidden w-9 shrink-0 text-right font-mono text-[12px] text-muted-foreground min-[380px]:block">{formatTime(duration)}</span>
        </div>
        <button type="button" disabled={isDeleting} className="grid size-10 shrink-0 place-items-center rounded-[13px] border-2 border-border text-muted-foreground transition-colors hover:border-coral hover:bg-coral/10 hover:text-coral focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" onClick={handleDelete} aria-label={`Delete ${generation.voiceName} render`}><Trash size={17} weight="regular" /></button>
        <button type="button" disabled={isSaving} className="grid size-10 shrink-0 place-items-center rounded-[13px] border-2 border-border text-muted-foreground transition-colors hover:border-primary hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" onClick={() => void handleSave()} aria-label={`Download ${generation.voiceName} audio`}><DownloadSimple size={17} weight="regular" /></button>
      </div>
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
        onEnded={() => { setIsPlaying(false); setPosition(0); releaseAudioPlayback(audioRef.current!); }}
      />
    </li>
  );
}

export function GenerationHistory({ generations, onDelete, onSave, onError }: GenerationHistoryProps) {
  return (
    <section aria-label="Recent renders">
      {generations.length === 0 ? (
        <div className="flex min-h-32 items-center gap-4 rounded-[20px] border-2 border-dashed border-border bg-card/80 p-4 text-[14px] text-muted-foreground">
          <DogBedIllustration className="h-16 w-auto shrink-0 text-primary" />
          <p>Nothing fetched yet — your first render will curl up here.</p>
        </div>
      ) : (
        <ol className="grid gap-3 pb-1">
          {generations.map((generation) => <RenderItem key={generation.id} generation={generation} onDelete={onDelete} onSave={onSave} onError={onError} />)}
        </ol>
      )}
    </section>
  );
}
