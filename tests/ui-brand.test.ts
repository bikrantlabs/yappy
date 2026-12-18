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
});
