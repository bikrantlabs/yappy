"use client";

import { useEffect } from "react";
import { isTauri, logSpike, resolveAudioUrl } from "./tauri-bridge";
import type { Generation } from "./types";

const SPIKE_ENABLED = process.env.NEXT_PUBLIC_YAPPY_SPIKE === "1";

export function SpikeAudioProbe({ generation }: { generation: Generation | null }) {
  useEffect(() => {
    if (!SPIKE_ENABLED || !generation || !isTauri()) return;

    const audio = new Audio();
    audio.preload = "metadata";
    const report = (message: string) => logSpike(`audio ${generation.id}: ${message}`);

    const onLoaded = () => {
      const seekable = audio.seekable.length
        ? `${audio.seekable.start(0).toFixed(3)}-${audio.seekable.end(0).toFixed(3)}`
        : "none";
      report(`loaded duration=${audio.duration.toFixed(3)} seekable=${seekable}`);
      if (Number.isFinite(audio.duration) && audio.duration > 1) {
        audio.currentTime = audio.duration / 2;
      }
    };

    const onSeeked = () => {
      report(`seeked currentTime=${audio.currentTime.toFixed(3)}`);
      audio
        .play()
        .then(() => report("play started"))
        .catch((error: unknown) => report(`play failed ${String(error)}`));
      window.setTimeout(() => {
        audio.pause();
        report(`paused currentTime=${audio.currentTime.toFixed(3)}`);
      }, 600);
    };

    const onError = () => {
      report(`error code=${audio.error?.code ?? "?"} message=${audio.error?.message ?? ""}`);
    };

    audio.addEventListener("loadedmetadata", onLoaded);
    audio.addEventListener("seeked", onSeeked);
    audio.addEventListener("error", onError);
    audio.src = resolveAudioUrl(generation);
    audio.load();

    return () => {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    };
  }, [generation]);

  return null;
}
