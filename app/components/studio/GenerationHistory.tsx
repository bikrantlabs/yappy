import { DownloadSimple, Pause, Play, Waveform } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import type { MouseEvent } from "react";
import { formatDate } from "./request-json";
import type { Generation } from "./types";

interface GenerationHistoryProps {
  generations: Generation[];
}

function formatTime(seconds: number) {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

function RenderItem({ generation }: { generation: Generation }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);
  const bars = Array.from({ length: 44 }, (_, index) => 22 + ((index * 37 + generation.id.length * 9) % 72));

  async function togglePlayback() {
    const audio = audioRef.current;
    if (!audio) return;

    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
      return;
    }

    await audio.play();
    setIsPlaying(true);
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
    <li className={`grid items-center gap-4 rounded-[14px] border border-[#e3ded2] bg-[#faf8f4] p-4 transition-colors md:grid-cols-[minmax(0,1fr)_376px] dark:border-white/10 dark:bg-[#151513] ${isPlaying ? "border-[#1f4fe0] dark:border-[#5b86ff]" : ""}`}>
      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-3 text-[15px]"><strong className="truncate font-semibold">{generation.voiceName}</strong><time className="shrink-0 font-mono text-[12px] text-[#7b776c] dark:text-[#8e897d]" dateTime={new Date(generation.createdAt).toISOString()}>{formatDate(generation.createdAt)}</time></div>
        <p className="mt-1.5 line-clamp-2 text-[14px] text-[#7b776c] dark:text-[#8e897d]">{generation.text}</p>
      </div>
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[12px] bg-[#f1ede4] p-2 dark:bg-[#10110f]">
          <button type="button" className="grid size-8 shrink-0 place-items-center rounded-full bg-[#1f4fe0] text-white transition-transform hover:scale-105 active:scale-95 dark:bg-[#5b86ff] dark:text-[#0b1020]" onClick={togglePlayback} aria-label={isPlaying ? "Pause" : "Play"}>{isPlaying ? <Pause size={12} weight="fill" /> : <Play size={12} weight="fill" />}</button>
          <span className="w-9 shrink-0 font-mono text-[12px] text-[#7b776c] dark:text-[#8e897d]">{formatTime(duration * progress)}</span>
          <div className="flex h-7.5 flex-1 cursor-pointer items-center gap-0.5" onClick={seek} aria-label="Seek audio">
            {bars.map((height, index) => (
              <span key={index} className={`block min-w-0.5 flex-1 rounded-full ${index / bars.length <= progress ? "bg-[#1f4fe0] dark:bg-[#5b86ff]" : "bg-[#7b776c]/45 dark:bg-white/25"}`} style={{ height: `${height}%` }} />
            ))}
          </div>
          <span className="w-9 shrink-0 text-right font-mono text-[12px] text-[#7b776c] dark:text-[#8e897d]">{formatTime(duration)}</span>
        </div>
        <a className="grid size-11 shrink-0 place-items-center rounded-[12px] border border-[#e3ded2] text-[#7b776c] transition-colors hover:border-[#1f4fe0] hover:text-[#1f4fe0] dark:border-white/10 dark:text-[#8e897d] dark:hover:border-[#5b86ff] dark:hover:text-[#5b86ff]" href={generation.audioUrl} download={`yappy-${generation.id}.wav`} aria-label={`Download ${generation.voiceName} audio`}><DownloadSimple size={18} weight="regular" /></a>
      </div>
      <audio
        ref={audioRef}
        className="hidden"
        preload="metadata"
        src={generation.audioUrl}
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || 0)}
        onTimeUpdate={(event) => {
          const audio = event.currentTarget;
          setPosition(audio.duration ? audio.currentTime / audio.duration : 0);
        }}
        onEnded={() => { setIsPlaying(false); setPosition(0); }}
      />
    </li>
  );
}

export function GenerationHistory({ generations }: GenerationHistoryProps) {
  return (
    <section className="mt-9" aria-labelledby="history-heading">
      <h2 id="history-heading" className="text-[20px] font-semibold tracking-[-0.015em]">Recent renders</h2>
      {generations.length === 0 ? (
        <div className="mt-3.5 flex min-h-28 items-center gap-3 rounded-[14px] border border-dashed border-[#e3ded2] p-5 text-[14px] text-[#7b776c] dark:border-[#2d2b26] dark:text-[#8e897d]">
          <Waveform size={24} weight="regular" aria-hidden="true" />
          <p>Your first render will appear here.</p>
        </div>
      ) : (
        <ol className="mt-3.5 grid gap-3"><RenderItems generations={generations} /></ol>
      )}
    </section>
  );
}

function RenderItems({ generations }: GenerationHistoryProps) {
  return <>{generations.map((generation) => <RenderItem key={generation.id} generation={generation} />)}</>;
}
