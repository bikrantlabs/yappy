import { ThemeToggle } from "./ThemeToggle";
import { HeartTag, YappyHead } from "./PetDecor";

interface StudioHeaderProps {
  isLoading: boolean;
  isGenerating: boolean;
}

export function StudioHeader({ isLoading, isGenerating }: StudioHeaderProps) {
  return (
    <header className="flex items-center justify-between gap-4 border-b-2 border-dashed border-border pb-5">
      <a className="flex min-w-0 items-center gap-3 text-[20px] font-bold tracking-[-0.01em] text-foreground no-underline" href="#top" aria-label="Yappy home">
        <span className="relative grid size-11 shrink-0 place-items-end justify-center rounded-[14px] border-2 border-cocoa bg-primary shadow-[3px_3px_0_0_var(--sticker-shadow)]" aria-hidden="true">
          <YappyHead className="absolute -top-3 left-1/2 h-auto w-[43px] -translate-x-1/2" />
          <HeartTag size={16} className="absolute -bottom-2 -right-2 text-gold" />
        </span>
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="hidden text-[11px] font-medium text-muted-foreground sm:block">Voice desk / 01</span>
          <span>Yappy</span>
        </span>
      </a>
      <div className="flex shrink-0 items-center gap-2.5">
        <div role="status" aria-live="polite" aria-atomic="true" className="flex h-10 items-center gap-2 rounded-full border-2 border-border bg-card px-3 text-[13px] font-medium text-muted-foreground shadow-[0_3px_0_0_var(--sticker-shadow)]">
          <span className={`size-2.5 rounded-full ${isGenerating ? "bg-coral" : isLoading ? "bg-gold" : "bg-primary"}`} />
          <span>{isGenerating ? "Fetching" : isLoading ? "Loading" : "Ready"}</span>
        </div>
        <ThemeToggle />
      </div>
    </header>
  );
}
