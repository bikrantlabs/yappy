"use client";

import { Moon, Sun } from "@phosphor-icons/react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { DARK_THEME_ENABLED } from "@/lib/features";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  if (!mounted || !DARK_THEME_ENABLED) return null;

  const isDark = resolvedTheme === "dark";

  return (
    <button
      type="button"
      className="grid size-10 place-items-center rounded-[12px] border-2 border-border bg-card text-muted-foreground shadow-[0_3px_0_0_var(--sticker-shadow)] transition-colors hover:border-primary hover:text-foreground"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label={`Switch to ${isDark ? "light" : "dark"} theme`}
      title={`Switch to ${isDark ? "light" : "dark"} theme`}
    >
      {isDark ? <Sun size={16} weight="regular" /> : <Moon size={16} weight="regular" />}
    </button>
  );
}
