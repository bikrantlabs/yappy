import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

async function source(file: string) {
  return readFile(new URL(`../app/components/${file}`, import.meta.url), "utf8");
}

function cssBlock(css: string, selector: string) {
  return css.match(new RegExp(`${selector.replace(".", "\\.")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
}

function token(block: string, name: string) {
  return block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1] ?? "";
}

function luminance(hex: string) {
  const channels = hex.replace("#", "").match(/../g)?.map((part) => parseInt(part, 16) / 255) ?? [];
  const linear = channels.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(block: string, foreground: string, background: string) {
  const fg = luminance(token(block, foreground));
  const bg = luminance(token(block, background));
  return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
}

describe("Yappy lightweight brand contract", () => {
  it("uses sentence-case chrome and non-pill controls", async () => {
    const header = await source("studio/StudioHeader.tsx");
    const generator = await source("studio/GeneratorPanel.tsx");
    const library = await source("studio/VoiceLibrary.tsx");

    expect(header).not.toMatch(/uppercase tracking/);
    expect(generator).not.toContain("rounded-full bg-[#1d1d1b]");
    expect(library).not.toContain("rounded-full bg-[#1d1d1b]");
  });

  it("keeps the Yappy product name and practical workspace", async () => {
    const header = await source("studio/StudioHeader.tsx");

    expect(header).toContain("Yappy");
  });

  it("defines the doghouse palette tokens and paw backdrop", async () => {
    const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
    expect(css).toContain("--primary: #2f9fae");
    expect(css).toContain("--background: #fff7ec");
    expect(css).toContain("--coral: #f07c72");
    expect(css).toContain("--primary: #5fcbd3");
    expect(css).toContain("--background: #1a1210");
    expect(css).toContain(".paw-backdrop");
    expect(css).toContain("scrollbar-gutter: stable both-edges");
  });

  it("blurs the Add Voice dialog backdrop and uses a custom waveform player", async () => {
    const dialog = await readFile(new URL("../components/ui/dialog.tsx", import.meta.url), "utf8");
    const addVoiceDialog = await source("studio/AddVoiceDialog.tsx");
    expect(dialog).toContain("backdrop-blur");
    expect(addVoiceDialog).toContain("WaveformPlayer");
    expect(addVoiceDialog).not.toContain("<audio controls");
    expect(addVoiceDialog).toContain("Minimum: {MIN_RECORDING_SECONDS} seconds · Maximum: 1 minute.");
    expect(addVoiceDialog).not.toContain("Recordings are normalized to 48 kHz WAV before saving.");
  });

  it("uses a paw-print page backdrop and larger pointer-following mascot", async () => {
    const studio = await source("TtsStudio.tsx");
    const generator = await source("studio/GeneratorPanel.tsx");
    expect(studio).toContain("paw-backdrop");
    expect(studio).toContain("pointer-events-none");
    expect(generator).toContain("size={112}");
    expect(generator).toContain("Sniffing out the right words");
    expect(generator).toContain("Generate");
    expect(generator).not.toContain("Fetch audio");
  });

  it("removes the old cobalt palette from the re-themed studio UI", async () => {
    const files = [
      "TtsStudio.tsx",
      "studio/StudioHeader.tsx",
      "studio/GeneratorPanel.tsx",
      "studio/VoiceLibrary.tsx",
      "studio/GenerationHistory.tsx",
      "studio/AddVoiceDialog.tsx",
      "studio/StudioFeedback.tsx",
      "studio/ThemeToggle.tsx",
    ];
    for (const file of files) {
      expect(await source(file)).not.toMatch(/#1f4fe0|#5b86ff/);
    }
  });

  it("themes the kennel library, dialog, history, and feedback", async () => {
    const library = await source("studio/VoiceLibrary.tsx");
    const dialog = await source("studio/AddVoiceDialog.tsx");
    const history = await source("studio/GenerationHistory.tsx");
    const feedback = await source("studio/StudioFeedback.tsx");
    expect(library).not.toContain("HeartTag");
    expect(dialog).toContain("Add a voice to the kennel");
    expect(history).toContain("curl up here");
    expect(history).toContain("DogBedIllustration");
    expect(feedback).toContain("Good pup!");
  });

  it("keeps light and dark text pairings at WCAG AA contrast", async () => {
    const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
    for (const selector of [":root", ".dark"]) {
      const block = cssBlock(css, selector);
      expect(contrast(block, "--primary-foreground", "--primary")).toBeGreaterThanOrEqual(4.5);
      expect(contrast(block, "--foreground", "--background")).toBeGreaterThanOrEqual(4.5);
      expect(contrast(block, "--muted-foreground", "--background")).toBeGreaterThanOrEqual(4.5);
      expect(contrast(block, "--secondary-foreground", "--secondary")).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps the sticky voice library working beside the scrollable page", async () => {
    const studio = await source("TtsStudio.tsx");
    expect(studio).toContain("overflow-x-clip");
    expect(studio).not.toContain("overflow-hidden");
  });

  it("renders studio feedback outside the animated drawer layout", async () => {
    const studio = await source("TtsStudio.tsx");
    expect(studio.indexOf("</Drawer>")).toBeLessThan(studio.indexOf("<StudioFeedback"));
  });

  it("provides a Webpack-compatible Tailwind build setup", async () => {
    const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
    const nextConfig = await readFile(new URL("../next.config.ts", import.meta.url), "utf8");

    expect(packageJson.scripts.dev).toContain("--webpack");
    expect(packageJson.scripts.build).toContain("--webpack");
    expect(packageJson.devDependencies["@tailwindcss/webpack"]).toBeTruthy();
    expect(nextConfig).toContain("@tailwindcss/webpack");
  });
});
