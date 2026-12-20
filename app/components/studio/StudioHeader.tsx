import { DrawerTrigger } from "@/components/ui/drawer";
import { ThemeToggle } from "./ThemeToggle";
import { YappyLogo } from "./PetDecor";

interface StudioHeaderProps {
  generationCount: number;
}

export function StudioHeader({ generationCount }: StudioHeaderProps) {
  return (
    <header className="flex items-center justify-between gap-2 border-b-2 border-dashed border-border pb-5 sm:gap-4">
      <a className="flex min-w-0 items-center text-foreground no-underline" href="#top" aria-label="Yappy home">
        <span className="shrink-0" aria-hidden="true">
          <YappyLogo className="h-auto w-[66px]" />
        </span>
      </a>
      <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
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
          <span className="hidden sm:inline">Recent renders</span>
          <span className="min-w-5 rounded-[8px] border-2 border-border bg-secondary px-1.5 py-0.5 text-center font-mono text-[11px] font-semibold leading-none text-muted-foreground">{generationCount}</span>
        </DrawerTrigger>
        <ThemeToggle />
      </div>
    </header>
  );
}
