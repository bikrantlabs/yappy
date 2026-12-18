import { mkdtempSync, rmSync, statSync, symlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  insertGeneration,
  insertVoice,
  listGenerations,
  listVoices,
  openDatabase,
  getDataDirectory,
} from "../../lib/tts/database";
import type { GenerationRecord, VoiceRecord } from "../../lib/tts/types";

const temporaryDirectories: string[] = [];

function makeTemporaryDirectory() {
  const directory = mkdtempSync(join(tmpdir(), "yappy-database-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("SQLite persistence", () => {
  it("starts with empty voice and generation libraries", () => {
    const dataDirectory = makeTemporaryDirectory();
    const database = openDatabase(dataDirectory);

    expect(listVoices(database)).toEqual([]);
    expect(listGenerations(database)).toEqual([]);
    expect(statSync(join(dataDirectory, "yappy.sqlite")).mode & 0o777).toBe(0o600);
    database.close();
  });

  it("persists voices and generations and lists newest records first", () => {
    const directory = makeTemporaryDirectory();
    const database = openDatabase(directory);
    const olderVoice: VoiceRecord = {
      id: "voice-old",
      name: "Older voice",
      sourcePath: join(directory, "voices", "old.wav"),
      tensorPath: join(directory, "voices", "old.safetensors"),
      createdAt: 100,
    };
    const newerVoice: VoiceRecord = {
      ...olderVoice,
      id: "voice-new",
      name: "Newer voice",
      createdAt: 200,
    };
    const olderGeneration: GenerationRecord = {
      id: "generation-old",
      text: "Older sentence",
      voiceId: olderVoice.id,
      voiceName: olderVoice.name,
      outputPath: join(directory, "outputs", "old.wav"),
      createdAt: 100,
    };
    const newerGeneration: GenerationRecord = {
      ...olderGeneration,
      id: "generation-new",
      text: "Newer sentence",
      voiceId: newerVoice.id,
      voiceName: newerVoice.name,
      outputPath: join(directory, "outputs", "new.wav"),
      createdAt: 200,
    };

    insertVoice(database, olderVoice);
    insertVoice(database, newerVoice);
    insertGeneration(database, olderGeneration);
    insertGeneration(database, newerGeneration);
    database.close();

    const reopenedDatabase = openDatabase(directory);
    expect(listVoices(reopenedDatabase)).toEqual([newerVoice, olderVoice]);
    expect(listGenerations(reopenedDatabase)).toEqual([newerGeneration, olderGeneration]);
    reopenedDatabase.close();
  });

  it("uses ~/.yappy as the default data directory", () => {
    expect(getDataDirectory()).toBe(resolve(homedir(), ".yappy"));
  });

  it("refuses a data-directory symlink instead of following it outside the requested root", () => {
    const realDirectory = makeTemporaryDirectory();
    const dataDirectory = join(makeTemporaryDirectory(), "linked-data");
    symlinkSync(realDirectory, dataDirectory, "dir");

    expect(() => openDatabase(dataDirectory)).toThrow();
  });

  it("refuses a dangling database-file symlink instead of creating a file at its target", () => {
    const dataDirectory = makeTemporaryDirectory();
    const outsideTarget = join(makeTemporaryDirectory(), "external.sqlite");
    symlinkSync(outsideTarget, join(dataDirectory, "yappy.sqlite"), "file");

    expect(() => openDatabase(dataDirectory)).toThrow();
    expect(statSync(outsideTarget, { throwIfNoEntry: false })).toBeUndefined();
  });
});
