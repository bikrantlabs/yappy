import { Waveform } from "@phosphor-icons/react";
import { ThemeToggle } from "./ThemeToggle";
import { ThinkingOrb } from "thinking-orbs";

interface StudioHeaderProps {
  isGenerating: boolean;
}

export function StudioHeader({ isGenerating }: StudioHeaderProps) {
  return (
    <header className="flex items-center justify-between border-b border-[#e3ded2] pb-5 dark:border-[#2d2b26]">
      <a className="flex items-center gap-3 text-[18px] font-semibold tracking-[-0.01em] text-[#1b1a17] no-underline dark:text-[#f1eee7]" href="#top" aria-label="Yappy home">
        <span className="grid size-9 place-items-center rounded-[10px] bg-[#1f4fe0] text-white" aria-hidden="true">
          <Waveform size={18} weight="bold" />
        </span>
        <span>Yappy</span>
      </a>
      


      <div className="flex items-center gap-2.5">
        <div className="flex h-9 items-center gap-2 rounded-full border border-[#e3ded2] bg-[#faf8f4] px-3 text-[13px] text-[#7b776c] dark:border-white/10 dark:bg-[#151513] dark:text-[#8e897d]">
          <span className={`size-2 rounded-full ${isGenerating ? "bg-[#d98a1a]" : "bg-[#1f9d63] dark:bg-[#3ec787]"}`} />
          <span>{isGenerating ? "Rendering" : "Ready"}</span>
        </div>
        <ThemeToggle />
      </div>
    </header>
  );
}
