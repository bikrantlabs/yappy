import type { SubmitEvent } from "react";
import { Waveform } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";


interface GeneratorPanelProps {
  text: string;
  isGenerating: boolean;
  selectedVoiceName: string;
  onTextChange: (text: string) => void;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
}

export function GeneratorPanel({
  text,
  isGenerating,
  selectedVoiceName,
  onTextChange,
  onSubmit,
}: GeneratorPanelProps) {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;

  return (
    <section className="pt-7" aria-labelledby="generate-heading">
      <div className="flex items-center justify-between gap-4">
        <h2 id="generate-heading" className="m-0 text-[22px] font-semibold tracking-[-0.015em]">
          Generate speech
        </h2>
        <div className="flex h-10 items-center gap-1" aria-label="Voice output idle" aria-hidden="true">
          {Array.from({ length: 26 }, (_, index) => (
            <span
              key={index}
              className={`block w-0.75 rounded-full bg-[#1f4fe0] dark:bg-[#5b86ff] ${
                isGenerating ? "animate-[yappy-wave_800ms_ease-in-out_infinite]" : ""
              }`}
              style={{ height: `${8 + ((index * 7) % 22)}px`, animationDelay: `${-index * 35}ms` }}
            />
          ))}
        </div>
      </div>

      <form className="mt-6" onSubmit={onSubmit}>
        <label className="mb-2.5 block text-[14px] font-medium text-[#7b776c] dark:text-[#8e897d]" htmlFor="speech-text">
          Script
        </label>
        <div className="overflow-hidden rounded-[14px] border border-[#e3ded2] bg-[#faf8f4] transition-[border-color,box-shadow] focus-within:border-[#1f4fe0] focus-within:ring-4 focus-within:ring-[#1f4fe0]/10 dark:border-white/10 dark:bg-[#10110f] dark:focus-within:border-[#5b86ff]">
          <Textarea
            id="speech-text"
            className="min-h-47.5 resize-y rounded-none border-0 bg-transparent px-4 py-4 text-[15px] leading-[1.6] shadow-none outline-none placeholder:text-[#7b776c] focus-visible:ring-0 dark:text-[#f1eee7] dark:placeholder:text-[#8e897d]"
            value={text}
            onChange={(event) => onTextChange(event.currentTarget.value)}
            maxLength={50_000}
            rows={7}
            placeholder="What should Yappy say?"
            required
          />
          <div className="h-0.5 bg-[#e3ded2] dark:bg-[#2d2b26]">
            <div
              className="h-full bg-[#1f4fe0] transition-[width] dark:bg-[#5b86ff]"
              style={{ width: `${Math.min(100, (text.length / 500) * 100)}%` }}
            />
          </div>
          <div className="flex justify-between px-4 py-2 text-[12px] text-[#7b776c] dark:text-[#8e897d]">
            <span>{words} {words === 1 ? "word" : "words"}</span>
            <span className="font-mono tabular-nums">{text.length.toLocaleString()} / 50,000</span>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-[14px] text-[#7b776c] dark:text-[#8e897d]">
            <Waveform size={16} weight="bold" aria-hidden="true" />
            <span className="rounded-full bg-[#e5ebfc] px-3 py-1.5 text-[13px] font-medium text-[#1f4fe0] dark:bg-[#1c2540] dark:text-[#5b86ff]">
              Voice <strong className="font-semibold">{selectedVoiceName}</strong>
            </span>
          </div>
          <Button
            className="h-12 w-full min-w-45 gap-3 rounded-[12px] bg-[#1f4fe0] px-5 text-[15px] font-semibold text-white transition-[transform,filter] hover:brightness-110 active:scale-[0.97] disabled:opacity-45 sm:w-auto dark:bg-[#5b86ff] dark:text-[#0b1020]"
            type="submit"
            disabled={isGenerating || !text.trim()}
          >
            <Waveform size={16} weight="bold" aria-hidden="true" />
            <span>{isGenerating ? "Rendering" : "Render audio"}</span>
          </Button>
        </div>
      </form>
    </section>
  );
}
