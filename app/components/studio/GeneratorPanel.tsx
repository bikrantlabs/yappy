import type { SubmitEvent } from "react";
import { Waveform } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { YappyPet } from "../YappyPet";
import { LatestAudio } from "./LatestAudio";
import type { Generation } from "./types";

interface GeneratorPanelProps {
  text: string;
  isLoading: boolean;
  isGenerating: boolean;
  selectedVoiceName: string;
  latestAudio: Generation | null;
  onTextChange: (text: string) => void;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
  onDeleteLatest: (id: string) => Promise<void>;
  onSaveLatest: (id: string) => Promise<void>;
}

const BAR_COLORS = ["bg-primary", "bg-gold", "bg-coral"];

export function GeneratorPanel({
  text,
  isLoading,
  isGenerating,
  selectedVoiceName,
  latestAudio,
  onTextChange,
  onSubmit,
  onDeleteLatest,
  onSaveLatest,
}: GeneratorPanelProps) {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const bubbleCopy = isGenerating
    ? "Sniffing out the right words…"
    : text.trim()
      ? "Tail’s wagging — time to fetch!"
      : "Woof! What should I say?";

  return (
    <section className="rounded-3xl border-2 border-border bg-card px-5 py-4 shadow-[0_8px_0_0_var(--sticker-shadow)] sm:p-6" aria-labelledby="generate-heading">
      <div className="flex items-start gap-3 sm:gap-4">
        <YappyPet size={112} thinking={isGenerating} className="-mt-2 h-auto w-[84px] shrink-0 sm:w-[112px]" />
        <div className="min-w-0 flex-1 pt-1">
          <div className="relative inline-block max-w-full rounded-[18px] border-2 border-border bg-background px-4 py-2.5 text-[13px] font-semibold text-foreground shadow-[2px_2px_0_0_var(--sticker-shadow)]">
            <span aria-hidden="true" className="absolute -left-1.5 top-5 size-3 rotate-45 border-b-2 border-l-2 border-border bg-background" />
            {bubbleCopy}
          </div>
          <h2 id="generate-heading" className="mt-3 text-[22px] font-bold tracking-[-0.015em]">
            Generate speech
          </h2>
        </div>
        <div className="render-waveform hidden h-10 shrink-0 items-center gap-1 sm:flex" aria-hidden="true">
          {Array.from({ length: 20 }, (_, index) => (
            <span
              key={index}
              className={`block w-0.75 rounded-full ${BAR_COLORS[index % BAR_COLORS.length]}`}
              style={{ height: `${8 + ((index * 7) % 22)}px`, transformOrigin: "center" }}
            />
          ))}
        </div>
      </div>

      <form className="mt-4" onSubmit={onSubmit}>
        <label className="mb-2 block text-[13px] font-semibold text-muted-foreground" htmlFor="speech-text">
          Script
        </label>
        <div className="overflow-hidden rounded-[18px] border-2 border-border bg-background transition-[border-color,box-shadow] focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15">
          <Textarea
            id="speech-text"
            className="max-h-80 min-h-47.5 resize-y overflow-y-auto rounded-none border-0 bg-transparent px-4 py-4 text-[18px] leading-[1.6] text-foreground shadow-none outline-none placeholder:text-muted-foreground focus-visible:ring-0 dark:bg-transparent"
            value={text}
            onChange={(event) => onTextChange(event.currentTarget.value)}
            maxLength={50_000}
            rows={7}
            placeholder="What should Yappy say?"
            required
          />
          <div className="h-1 bg-border" aria-hidden="true">
            <div
              className="h-full rounded-full bg-gradient-to-r from-primary via-gold to-coral transition-[width]"
              style={{ width: `${(text.length / 50_000) * 100}%`, minWidth: text.length > 0 ? 8 : 0 }}
            />
          </div>
          <div className="flex justify-between px-4 py-2 text-[12px] text-muted-foreground">
            <span>{words} {words === 1 ? "word" : "words"}</span>
            <span className="font-mono tabular-nums">{text.length.toLocaleString()} / 50,000</span>
          </div>
        </div>

        {latestAudio ? <LatestAudio key={latestAudio.id} generation={latestAudio} onDelete={onDeleteLatest} onSave={onSaveLatest} /> : null}

        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-[14px] text-muted-foreground">
            <Waveform size={16} weight="bold" aria-hidden="true" />
            <span className="rounded-[12px] border-2 border-border bg-secondary px-3 py-1.5 text-[13px] font-medium text-secondary-foreground">
              Voice <strong className="font-bold">{selectedVoiceName}</strong>
            </span>
          </div>
          <Button
            className="h-12 w-full min-w-45 gap-3 rounded-[16px] border-2 border-[#145f69] bg-[#1d7a86] px-5 text-[15px] font-bold text-white transition-colors hover:bg-[#176c77] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:bg-[#145f69] disabled:cursor-not-allowed disabled:border-border disabled:bg-muted disabled:text-muted-foreground sm:w-auto"
            type="submit"
            disabled={isLoading || isGenerating || selectedVoiceName === "No voice" || !text.trim()}
          >
            <Waveform size={16} weight="bold" aria-hidden="true" />
            <span>{isGenerating ? "Fetching…" : "Fetch audio"}</span>
          </Button>
        </div>
      </form>
    </section>
  );
}
