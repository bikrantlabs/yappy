import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

async function source(file: string) {
  return readFile(new URL(`../app/components/${file}`, import.meta.url), "utf8");
}

describe("Yappy lightweight brand contract", () => {
  it("uses sentence-case chrome and non-pill controls", async () => {
    const header = await source("studio/StudioHeader.tsx");
    const generator = await source("studio/GeneratorPanel.tsx");
    const library = await source("studio/VoiceLibrary.tsx");

    expect(header).toContain("Voice desk / 01");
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
  });

  it("uses a paw-print page backdrop and larger pointer-following mascot", async () => {
    const studio = await source("TtsStudio.tsx");
    const generator = await source("studio/GeneratorPanel.tsx");
    expect(studio).toContain("paw-backdrop");
    expect(studio).toContain("pointer-events-none");
    expect(generator).toContain("size={112}");
    expect(generator).toContain("Sniffing out the right words");
    expect(generator).toContain("Fetch audio");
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
    expect(library).toContain("HeartTag");
    expect(dialog).toContain("Add a voice to the kennel");
    expect(history).toContain("curl up here");
    expect(history).toContain("DogBedIllustration");
    expect(feedback).toContain("Good pup!");
  });
});
