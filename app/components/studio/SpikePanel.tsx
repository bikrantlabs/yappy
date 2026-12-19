"use client";

import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState, useSyncExternalStore } from "react";
import { isTauri, logSpike, resolveAudioUrl } from "./tauri-bridge";
import type { Generation } from "./types";

const SPIKE_ENABLED = process.env.NEXT_PUBLIC_YAPPY_SPIKE === "1";
const subscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export function SpikePanel({ generation }: { generation: Generation | null }) {
  const [last, setLast] = useState("");
  const mounted = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);

  useEffect(() => {
    if (!mounted || !SPIKE_ENABLED || !isTauri() || !generation?.audioPath) return;
    invoke<{ name: string; size: number; mime: string }>("probe_voice_file", { path: generation.audioPath })
      .then((info) => logSpike(`probe_voice_file ok ${JSON.stringify(info)}`))
      .catch((error: unknown) => logSpike(`probe_voice_file failed ${String(error)}`));
  }, [mounted, generation]);

  if (!mounted || !SPIKE_ENABLED || !isTauri()) return null;

  async function pickVoiceFile() {
    logSpike("dialog open() called");
    let path: string | null = null;
    try {
      path = await invoke<string | null>("pick_voice_file");
      logSpike(`dialog resolved ${JSON.stringify(path)}`);
    } catch (error) {
      logSpike(`dialog open failed ${String(error)}`);
      return;
    }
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

  function testClipboard() {
    navigator.clipboard
      .writeText("yappy clipboard test")
      .then(() => logSpike("clipboard write ok"))
      .catch((error: unknown) => logSpike(`clipboard write failed ${String(error)}`));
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
      <button type="button" onClick={testClipboard} className="rounded border border-border px-2 py-1 text-left">
        Spike: test clipboard
      </button>
      <button type="button" onClick={testDownload} disabled={!generation} className="rounded border border-border px-2 py-1 text-left disabled:opacity-40">
        Spike: test download
      </button>
      {last ? <p className="truncate text-muted-foreground">{last}</p> : null}
    </div>
  );
}
