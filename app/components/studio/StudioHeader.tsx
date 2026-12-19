import { ClockCounterClockwise } from "@phosphor-icons/react";
import { DrawerTrigger } from "@/components/ui/drawer";
import { ThemeToggle } from "./ThemeToggle";
import { YappyLogo } from "./PetDecor";

interface StudioHeaderProps {
  isLoading: boolean;
  isGenerating: boolean;
  generationCount: number;
}

export function StudioHeader({ isLoading, isGenerating, generationCount }: StudioHeaderProps) {
  return (
    <header className="flex items-center justify-between gap-2 border-b-2 border-dashed border-border pb-5 sm:gap-4">
      <a className="flex min-w-0 items-center gap-3 text-[20px] font-bold tracking-[-0.01em] text-foreground no-underline" href="#top" aria-label="Yappy home">
        <span className="shrink-0" aria-hidden="true">
          <YappyLogo className="h-auto w-[66px]" />
        </span>
        <span className="flex min-w-0 flex-col leading-tight">
          <span>Yappy</span>
        </span>
      </a>
      <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
        <div role="status" aria-live="polite" aria-atomic="true" className="flex h-10 items-center gap-2 rounded-full border-2 border-border bg-card px-3 text-[13px] font-medium text-muted-foreground shadow-[0_3px_0_0_var(--sticker-shadow)]">
          <span className={`size-2.5 rounded-full ${isGenerating ? "bg-coral" : isLoading ? "bg-gold" : "bg-primary"}`} />
          <span className="sr-only sm:not-sr-only">{isGenerating ? "Fetching" : isLoading ? "Loading" : "Ready"}</span>
        </div>
        <DrawerTrigger
          render={
            <button
              type="button"
              data-history-trigger
              aria-label={`Recent renders (${generationCount})`}
              className="flex h-10 items-center gap-2 rounded-full border-2 border-border bg-card px-3 text-[13px] font-semibold text-foreground shadow-[0_3px_0_0_var(--sticker-shadow)] transition-colors hover:border-primary hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            />
          }
        >
          <span data-history-icon className="grid place-items-center text-primary">
            <ClockCounterClockwise size={17} weight="bold" aria-hidden="true" />
          </span>
          <span className="hidden sm:inline">Recent renders</span>
          <span className="min-w-5 rounded-[8px] border-2 border-border bg-secondary px-1.5 py-0.5 text-center font-mono text-[11px] font-semibold leading-none text-muted-foreground">{generationCount}</span>
        </DrawerTrigger>
        <ThemeToggle />
      </div>
    </header>
  );
}
