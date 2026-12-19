import { chmodSync, lstatSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PRESET_VOICES } from "./presets";
import type { GenerationRecord, VoiceRecord } from "./types";

export function getDataDirectory(): string {
  return resolve(homedir(), ".yappy");
}

function lstatIfPresent(path: string) {
  try {
    return lstatSync(/* turbopackIgnore: true */ path);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

export function openDatabase(dataDir: string): DatabaseSync {
  const directory = resolve(dataDir);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (lstatSync(directory).isSymbolicLink()) throw new Error("Yappy data directory cannot be a symbolic link.");
  chmodSync(directory, 0o700);

  const databasePath = join(directory, "yappy.sqlite");
  for (const filePath of [databasePath, `${databasePath}-wal`, `${databasePath}-shm`]) {
    if (lstatIfPresent(filePath)?.isSymbolicLink()) {
      throw new Error("Yappy database files cannot be symbolic links.");
    }
  }
  const database = new DatabaseSync(databasePath, { timeout: 5000 });
  chmodSync(databasePath, 0o600);
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS voices (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      source_path TEXT NOT NULL,
      tensor_path TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS generations (
      id TEXT PRIMARY KEY,
      text TEXT NOT NULL,
      voice_id TEXT NOT NULL,
      voice_name TEXT NOT NULL,
      output_path TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS generations_created_at_idx
      ON generations(created_at DESC);
  `);

  // Older databases tied generations to voices with a foreign key; drop it so
  // deleting an uploaded voice keeps its already-generated renders playable.
  const generationsSchema = database
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'generations'")
    .get() as { sql?: string } | undefined;
  if (generationsSchema?.sql?.includes("REFERENCES")) {
    database.exec(`
      PRAGMA foreign_keys = OFF;
      ALTER TABLE generations RENAME TO generations_legacy;
      DROP INDEX IF EXISTS generations_created_at_idx;
      CREATE TABLE generations (
        id TEXT PRIMARY KEY,
        text TEXT NOT NULL,
        voice_id TEXT NOT NULL,
        voice_name TEXT NOT NULL,
        output_path TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      INSERT INTO generations (id, text, voice_id, voice_name, output_path, created_at)
        SELECT id, text, voice_id, voice_name, output_path, created_at FROM generations_legacy;
      DROP TABLE generations_legacy;
      CREATE INDEX IF NOT EXISTS generations_created_at_idx ON generations(created_at DESC);
      PRAGMA foreign_keys = ON;
    `);
  }
  const addPresetVoice = database.prepare(
    `INSERT OR IGNORE INTO voices (id, name, source_path, tensor_path, created_at)
     VALUES (?, ?, ?, ?, 0)`,
  );
  for (const voice of PRESET_VOICES) {
    addPresetVoice.run(voice.id, voice.name, `preset:${voice.cliVoice}`, `preset:${voice.cliVoice}`);
  }
  for (const sidecarPath of [`${databasePath}-wal`, `${databasePath}-shm`]) {
    if (lstatIfPresent(sidecarPath)) chmodSync(sidecarPath, 0o600);
  }

  return database;
}

export function deleteVoice(database: DatabaseSync, id: string): boolean {
  const result = database.prepare(`DELETE FROM voices WHERE id = ?`).run(id);
  return Number(result.changes) > 0;
}

export function insertVoice(database: DatabaseSync, voice: VoiceRecord): void {
  database
    .prepare(
      `INSERT INTO voices (id, name, source_path, tensor_path, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(voice.id, voice.name, voice.sourcePath, voice.tensorPath, voice.createdAt);
}

export function listVoices(database: DatabaseSync): VoiceRecord[] {
  return database
    .prepare(
      `SELECT id, name, source_path AS sourcePath, tensor_path AS tensorPath,
              created_at AS createdAt
       FROM voices
      WHERE source_path NOT LIKE 'preset:%'
       ORDER BY created_at DESC, id DESC`,
    )
    .all() as unknown as VoiceRecord[];
}

export function findVoice(database: DatabaseSync, id: string): VoiceRecord | undefined {
  return database
    .prepare(
      `SELECT id, name, source_path AS sourcePath, tensor_path AS tensorPath,
              created_at AS createdAt
       FROM voices WHERE id = ?`,
    )
    .get(id) as unknown as VoiceRecord | undefined;
}

export function insertGeneration(database: DatabaseSync, generation: GenerationRecord): void {
  database
    .prepare(
      `INSERT INTO generations
        (id, text, voice_id, voice_name, output_path, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      generation.id,
      generation.text,
      generation.voiceId,
      generation.voiceName,
      generation.outputPath,
      generation.createdAt,
    );
}

export function listGenerations(database: DatabaseSync): GenerationRecord[] {
  return database
    .prepare(
      `SELECT id, text, voice_id AS voiceId, voice_name AS voiceName,
              output_path AS outputPath, created_at AS createdAt
       FROM generations
       ORDER BY created_at DESC, id DESC`,
    )
    .all() as unknown as GenerationRecord[];
}

export function findGeneration(
  database: DatabaseSync,
  id: string,
): GenerationRecord | undefined {
  return database
    .prepare(
      `SELECT id, text, voice_id AS voiceId, voice_name AS voiceName,
              output_path AS outputPath, created_at AS createdAt
       FROM generations WHERE id = ?`,
    )
    .get(id) as unknown as GenerationRecord | undefined;
}

export function deleteGeneration(database: DatabaseSync, id: string): boolean {
  const result = database.prepare(`DELETE FROM generations WHERE id = ?`).run(id);
  return Number(result.changes) > 0;
}
