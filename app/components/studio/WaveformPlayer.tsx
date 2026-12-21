import { Pause, Play } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { claimAudioPlayback, releaseAudioPlayback } from "./audio-playback";
import { formatDuration } from "./recorder";

interface WaveformPlayerProps {
  src: string;
  bars: number[];
  durationMs: number;
  label?: string;
}

export function WaveformPlayer({ src, bars, durationMs, label = "Recorded audio" }: WaveformPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [durationSeconds, setDurationSeconds] = useState(Math.max(0, durationMs / 1000));

  useEffect(() => {
    return () => {
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        releaseAudioPlayback(audio);
      }
    };
  }, [src]);

  async function togglePlayback() {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
      return;
    }
    claimAudioPlayback(audio);
    try {
      await audio.play();
      setIsPlaying(true);
    } catch {
      releaseAudioPlayback(audio);
      setIsPlaying(false);
    }
  }

  function seek(event: MouseEvent<HTMLDivElement>) {
    const audio = audioRef.current;
    if (!audio) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * (durationSeconds || 0);
    setPosition(ratio);
  }

  const progress = Math.min(1, Math.max(0, position));

  return (
    <div className="flex items-center gap-2 rounded-[14px] border border-border bg-background p-2" aria-label={label}>
      <button
        type="button"
        className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-[0_2px_0_0_var(--button-shadow)] transition-[transform,filter,box-shadow] hover:scale-105 hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-px active:shadow-none"
        onClick={() => void togglePlayback()}
        aria-label={isPlaying ? `Pause ${label.toLowerCase()}` : `Play ${label.toLowerCase()}`}
      >
        {isPlaying ? <Pause size={12} weight="fill" aria-hidden="true" /> : <Play size={12} weight="fill" aria-hidden="true" />}
      </button>
      <span className="w-9 shrink-0 font-mono text-[12px] text-muted-foreground">{formatDuration(progress * durationSeconds * 1000)}</span>
      <div
        className="flex h-7.5 min-w-0 flex-1 cursor-pointer items-center justify-between gap-0 overflow-hidden sm:gap-0.5"
        onClick={seek}
        role="slider"
        tabIndex={0}
        aria-label={`Seek ${label.toLowerCase()}`}
        aria-valuemin={0}
        aria-valuemax={Math.round(durationSeconds)}
        aria-valuenow={Math.round(progress * durationSeconds)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          const audio = audioRef.current;
          if (!audio) return;
          const delta = event.key === "ArrowRight" ? 1 : -1;
          const nextTime = Math.min(durationSeconds, Math.max(0, audio.currentTime + delta));
          audio.currentTime = nextTime;
          setPosition(durationSeconds ? nextTime / durationSeconds : 0);
        }}
      >
        {bars.map((height, index) => (
          <span
            key={index}
            className={`block max-w-[3px] min-w-0 flex-1 rounded-full ${index / bars.length <= progress ? "bg-primary" : "bg-peach-deep/45 dark:bg-muted-foreground/25"}`}
            style={{ height: `${height}%` }}
          />
        ))}
      </div>
      <span className="w-9 shrink-0 text-right font-mono text-[12px] text-muted-foreground">{formatDuration(durationSeconds * 1000)}</span>
      <audio
        ref={audioRef}
        className="hidden"
        preload="metadata"
        src={src}
        onLoadedMetadata={(event) => {
          const loadedDuration = event.currentTarget.duration;
          if (Number.isFinite(loadedDuration) && loadedDuration > 0) {
            setDurationSeconds(loadedDuration);
          }
        }}
        onTimeUpdate={(event) => {
          const audio = event.currentTarget;
          const total = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : durationSeconds;
          setPosition(total ? audio.currentTime / total : 0);
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={(event) => {
          setIsPlaying(false);
          releaseAudioPlayback(event.currentTarget);
        }}
        onEnded={() => {
          setIsPlaying(false);
          setPosition(0);
          if (audioRef.current) releaseAudioPlayback(audioRef.current);
        }}
      />
    </div>
  );
}
