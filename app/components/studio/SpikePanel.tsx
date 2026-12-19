"use client";

import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState, useSyncExternalStore } from "react";
import { isTauri, logSpike, resolveAudioUrl } from "./tauri-bridge";
import type { Generation } from "./types";

const SPIKE_ENABLED = process.env.NEXT_PUBLIC_YAPPY_SPIKE === "1";
const IS_DEV = process.env.NODE_ENV === "development";
const subscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export function SpikePanel({ generation }: { generation: Generation | null }) {
  const [last, setLast] = useState("");
  const mounted = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);

  useEffect(() => {
    if (!SPIKE_ENABLED || !isTauri()) return;
    navigator.clipboard
      .writeText("yappy clipboard test")
      .then(() => logSpike("clipboard write ok"))
      .catch((error: unknown) => logSpike(`clipboard write failed ${String(error)}`));
  }, []);

  useEffect(() => {
    if (!mounted || !SPIKE_ENABLED || !isTauri() || !generation?.audioPath) return;
    invoke<{ name: string; size: number; mime: string }>("probe_voice_file", { path: generation.audioPath })
      .then((info) => logSpike(`probe_voice_file ok ${JSON.stringify(info)}`))
      .catch((error: unknown) => logSpike(`probe_voice_file failed ${String(error)}`));
  }, [mounted, generation]);

  useEffect(() => {
    if (!mounted || !SPIKE_ENABLED || !IS_DEV || !isTauri()) return;
    if (window.sessionStorage.getItem("yappy-spike-dialog") === "1") return;
    window.sessionStorage.setItem("yappy-spike-dialog", "1");
    const timer = window.setTimeout(() => {
      void pickVoiceFile();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [mounted]);

  useEffect(() => {
    if (!mounted || !SPIKE_ENABLED || !isTauri() || !generation) return;
    if (window.sessionStorage.getItem("yappy-spike-download") === generation.id) return;
    window.sessionStorage.setItem("yappy-spike-download", generation.id);
    const timer = window.setTimeout(() => {
      const anchor = document.createElement("a");
      anchor.href = resolveAudioUrl(generation);
      anchor.download = `yappy-spike-${generation.id}.wav`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      logSpike(`auto download clicked for ${generation.id}`);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [mounted, generation]);

  if (!mounted || !SPIKE_ENABLED || !isTauri()) return null;

  async function pickVoiceFile() {
    const path = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "Audio", extensions: ["wav", "mp3"] }],
    });
    if (typeof path !== "string") {
      logSpike("dialog cancelled");
      return;
    }
    try {
      const info = await invoke("probe_voice_file", { path });
      logSpike(`dialog picked ${JSON.stringify(info)}`);
      setLast(JSON.stringify(info));
    } catch (error) {
      logSpike(`dialog probe failed ${String(error)}`);
      setLast(String(error));
    }
  }

  function testDownload() {
    if (!generation) return;
    const anchor = document.createElement("a");
    anchor.href = resolveAudioUrl(generation);
    anchor.download = `yappy-spike-${generation.id}.wav`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    logSpike(`download clicked for ${generation.id}`);
  }

  return (
    <div className="fixed bottom-3 left-3 z-70 flex max-w-64 flex-col gap-1 rounded-lg border-2 border-border bg-card p-2 text-[12px] shadow-lg">
      <button type="button" onClick={() => void pickVoiceFile()} className="rounded border border-border px-2 py-1 text-left">
        Spike: pick voice file
      </button>
      <button type="button" onClick={testDownload} disabled={!generation} className="rounded border border-border px-2 py-1 text-left disabled:opacity-40">
        Spike: test download
      </button>
      {last ? <p className="truncate text-muted-foreground">{last}</p> : null}
    </div>
  );
}
