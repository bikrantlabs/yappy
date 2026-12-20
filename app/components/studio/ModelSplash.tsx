"use client";

import { ArrowClockwise, FolderOpen } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { PawPrint, YappyLogo } from "./PetDecor";
import type { ModelStatus } from "./tauri-bridge";

interface ModelSplashProps {
  status: ModelStatus | null;
  leaving: boolean;
  onRetry: () => void;
  onShowLogs: () => void;
}

const BAR_COLORS = ["bg-primary", "bg-gold", "bg-coral"];
interface PawPosition {
  top?: string;
  bottom?: string;
  left?: string;
  right?: string;
  size: number;
  delay: string;
  rotate: string;
}

const PAWS: PawPosition[] = [
  { top: "14%", left: "12%", size: 26, delay: "0s", rotate: "-18deg" },
  { top: "24%", right: "14%", size: 20, delay: "1.2s", rotate: "22deg" },
  { bottom: "22%", left: "18%", size: 18, delay: "2.1s", rotate: "12deg" },
  { bottom: "15%", right: "12%", size: 28, delay: "0.6s", rotate: "-10deg" },
  { top: "52%", left: "7%", size: 14, delay: "2.8s", rotate: "30deg" },
  { top: "58%", right: "8%", size: 15, delay: "1.7s", rotate: "-28deg" },
];

function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

function formatMegabytes(bytes: number): string {
  if (bytes <= 0) return "";
  const megabytes = bytes / (1024 * 1024);
  return megabytes >= 100 ? `${megabytes.toFixed(0)} MB` : `${megabytes.toFixed(1)} MB`;
}

function ElapsedClock() {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return <>{formatElapsed(seconds)} elapsed</>;
}

function copyFor(status: ModelStatus | null) {
  if (!status) {
    return {
      title: "Checking your voice model",
      description: "Making sure Yappy is ready to speak.",
      status: "Checking voice model…",
      stage: "checking" as const,
    };
  }
  if (status.state === "ready") {
    return {
      title: "Voice model ready",
      description: "Everything is warmed up. Let’s make some noise.",
      status: "Ready",
      stage: "ready" as const,
    };
  }
  if (status.state === "error") {
    return {
      title: "Couldn’t download the voice model",
      description:
        status.message ?? "Check your internet connection and try again.",
      status: "Download failed",
      stage: "error" as const,
    };
  }
  if (status.state === "missing" || status.stage === "downloading" || status.stage === null) {
    return {
      title: "Downloading voice model",
      description: "First launch only - Yappy is downloading the models",
      status: "Downloading voice model…",
      stage: "downloading" as const,
    };
  }
  if (status.stage === "loading") {
    return {
      title: "Loading voice model",
      description: "Unpacking the speech engine and getting it ready.",
      status: "Loading voice model…",
      stage: "loading" as const,
    };
  }
  return {
    title: "Warming up voice cloning",
    description: "Teaching Yappy how to use your voices. Almost there.",
    status: "Warming up voice cloning…",
    stage: "preparing" as const,
  };
}

export function ModelSplash({ status, leaving, onRetry, onShowLogs }: ModelSplashProps) {
  const logoRef = useRef<HTMLDivElement>(null);
  const copy = copyFor(status);

  useEffect(() => {
    const logo = logoRef.current;
    if (!logo || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let cancelled = false;
    let animation: Animation | null = null;

    const bob = () => {
      if (cancelled) return;
      const lift = 5 + Math.random() * 5;
      const tilt = (Math.random() * 2 - 1) * 4.5;
      const drift = (Math.random() * 2 - 1) * 2.5;
      const duration = 2400 + Math.random() * 1800;
      animation = logo.animate(
        [
          { transform: "translate3d(0, 0, 0) rotate(0deg)" },
          { transform: `translate3d(${drift}px, ${-lift}px, 0) rotate(${tilt}deg)`, offset: 0.5 },
          { transform: "translate3d(0, 0, 0) rotate(0deg)" },
        ],
        { duration, easing: "cubic-bezier(0.37, 0, 0.63, 1)", iterations: 1 },
      );
      animation.onfinish = () => bob();
    };

    bob();
    return () => {
      cancelled = true;
      animation?.cancel();
    };
  }, []);
  const isError = copy.stage === "error";
  const showProgressMeta = copy.stage === "downloading" || copy.stage === "loading" || copy.stage === "preparing";
  const downloadedBytes = status?.downloadedBytes ?? 0;
  const totalBytes = status?.totalBytes ?? 0;
  const downloadedLabel = formatMegabytes(downloadedBytes);
  const totalLabel = formatMegabytes(totalBytes);
  const progress =
    totalBytes > 0 ? Math.min(100, Math.max(0, (downloadedBytes / totalBytes) * 100)) : null;
  const progressWidth = copy.stage === "ready" ? 100 : progress;

  return (
    <div
      className={`fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-background px-6 text-foreground transition-opacity duration-500 ${leaving ? "pointer-events-none opacity-0" : "opacity-100"}`}
      role="status"
      aria-live="polite"
    >
      <div aria-hidden="true" className="paw-backdrop pointer-events-none absolute inset-0 opacity-[0.12] dark:opacity-[0.08]" />
      <div aria-hidden="true" className="splash-blob pointer-events-none absolute -left-24 top-10 size-80 rounded-full bg-teal-soft blur-3xl" />
      <div aria-hidden="true" className="splash-blob-slow pointer-events-none absolute -right-20 bottom-4 size-96 rounded-full bg-secondary blur-3xl" />
      <div aria-hidden="true" className="splash-blob pointer-events-none absolute left-1/2 top-1/3 size-64 -translate-x-1/2 rounded-full bg-gold/20 blur-3xl" />

      {PAWS.map((paw, index) => (
        <span
          key={index}
          aria-hidden="true"
          className="splash-paw pointer-events-none absolute text-primary/25 dark:text-primary/20"
          style={{
            top: paw.top,
            bottom: paw.bottom,
            left: paw.left,
            right: paw.right,
            animationDelay: paw.delay,
            transform: `rotate(${paw.rotate})`,
          }}
        >
          <PawPrint size={paw.size} />
        </span>
      ))}

      <div className="relative flex w-full max-w-md flex-col items-center text-center">
        <div ref={logoRef} className={`relative grid size-32 place-items-center rounded-[32px] border-2 border-border bg-card shadow-[0_10px_0_0_var(--sticker-shadow)] ${isError ? "" : "splash-glow"}`}>
          <YappyLogo className="h-auto w-28" />
        </div>

        <p className="mt-7 text-[13px] font-bold text-primary">Yappy</p>
        <h1 className="mt-1 text-[30px] font-bold leading-tight tracking-[-0.02em] text-foreground sm:text-[34px]">
          {copy.title}
        </h1>
        <p className="mt-2.5 max-w-sm text-[14px] leading-6 text-muted-foreground">
          {copy.description}
        </p>

        {isError ? (
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onRetry}
              className="flex h-11 items-center gap-2 rounded-[14px] border-2 border-[#145f69] bg-[#1d7a86] px-5 text-[14px] font-bold text-white transition-colors hover:bg-[#176c77] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:bg-[#145f69]"
            >
              <ArrowClockwise size={16} weight="bold" aria-hidden="true" />
              Try again
            </button>
            <button
              type="button"
              onClick={onShowLogs}
              className="flex h-11 items-center gap-2 rounded-[14px] border-2 border-border bg-card px-5 text-[14px] font-bold text-foreground transition-colors hover:border-primary hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <FolderOpen size={16} weight="regular" aria-hidden="true" />
              Show logs
            </button>
            <p className="mt-1 w-full text-[12px] leading-5 text-muted-foreground">
              Partial downloads are kept, so retrying can pick up where it left off.
            </p>
          </div>
        ) : (
          <>
            <div className="mt-6 flex h-10 items-center gap-1" aria-hidden="true">
              {Array.from({ length: 24 }, (_, index) => (
                <span
                  key={index}
                  className={`splash-bar block w-1 rounded-full ${BAR_COLORS[index % BAR_COLORS.length]}`}
                  style={{
                    height: `${12 + ((index * 11) % 26)}px`,
                    animationDelay: `${(index % 8) * 0.09}s`,
                  }}
                />
              ))}
            </div>

            <div className="mt-6 w-full">
              <div
                className="h-2.5 w-full overflow-hidden rounded-full border-2 border-border bg-secondary"
                role="progressbar"
                aria-label="Preparing voice model"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressWidth !== null ? Math.round(progressWidth) : undefined}
              >
                <div
                  className={`splash-progress-fill h-full rounded-full bg-gradient-to-r from-primary via-gold to-coral ${copy.stage === "ready" ? "is-done" : ""} ${progressWidth !== null && copy.stage !== "ready" ? "is-determinate" : ""}`}
                  style={progressWidth !== null && copy.stage !== "ready" ? { width: `${progressWidth}%` } : undefined}
                />
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-3 text-[12px] text-muted-foreground">
                <span className="font-semibold text-foreground/80">{copy.status}</span>
                <span className="font-mono tabular-nums">
                  {showProgressMeta ? (
                    <>
                      <ElapsedClock />
                      {downloadedLabel
                        ? ` · ${downloadedLabel}${totalLabel && totalLabel !== downloadedLabel ? ` / ${totalLabel}` : ""}`
                        : ""}
                    </>
                  ) : null}
                </span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
