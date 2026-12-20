use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use crate::error::AppError;
use crate::{paths, presets};

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VoiceDto {
    pub id: String,
    pub name: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GenerationDto {
    pub id: String,
    pub text: String,
    pub voice_id: String,
    pub voice_name: String,
    pub created_at: i64,
    pub audio_path: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct VoiceRecord {
    pub id: String,
    pub name: String,
    pub source_path: String,
    pub tensor_path: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct GenerationRecord {
    pub id: String,
    pub text: String,
    pub voice_id: String,
    pub voice_name: String,
    pub output_path: String,
    pub created_at: i64,
}

pub fn insert_voice(connection: &Connection, voice: &VoiceRecord) -> Result<(), AppError> {
    connection.execute(
        "INSERT INTO voices (id, name, source_path, tensor_path, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            voice.id,
            voice.name,
            voice.source_path,
            voice.tensor_path,
            voice.created_at
        ],
    )?;
    Ok(())
}

pub fn find_voice(connection: &Connection, id: &str) -> Result<Option<VoiceRecord>, AppError> {
    let voice = connection
        .query_row(
            "SELECT id, name, source_path, tensor_path, created_at
             FROM voices WHERE id = ?1",
            params![id],
            |row| {
                Ok(VoiceRecord {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    source_path: row.get(2)?,
                    tensor_path: row.get(3)?,
                    created_at: row.get(4)?,
                })
            },
        )
        .optional()?;
    Ok(voice)
}

pub fn delete_voice(connection: &Connection, id: &str) -> Result<bool, AppError> {
    let changes = connection.execute("DELETE FROM voices WHERE id = ?1", params![id])?;
    Ok(changes > 0)
}

pub fn insert_generation(
    connection: &Connection,
    generation: &GenerationRecord,
) -> Result<(), AppError> {
    connection.execute(
        "INSERT INTO generations
          (id, text, voice_id, voice_name, output_path, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            generation.id,
            generation.text,
            generation.voice_id,
            generation.voice_name,
            generation.output_path,
            generation.created_at
        ],
    )?;
    Ok(())
}

pub fn find_generation(
    connection: &Connection,
    id: &str,
) -> Result<Option<GenerationRecord>, AppError> {
    let generation = connection
        .query_row(
            "SELECT id, text, voice_id, voice_name, output_path, created_at
             FROM generations WHERE id = ?1",
            params![id],
            |row| {
                Ok(GenerationRecord {
                    id: row.get(0)?,
                    text: row.get(1)?,
                    voice_id: row.get(2)?,
                    voice_name: row.get(3)?,
                    output_path: row.get(4)?,
                    created_at: row.get(5)?,
                })
            },
        )
        .optional()?;
    Ok(generation)
}

pub fn delete_generation(connection: &Connection, id: &str) -> Result<bool, AppError> {
    let changes = connection.execute("DELETE FROM generations WHERE id = ?1", params![id])?;
    Ok(changes > 0)
}

fn sidecar_path(database_path: &Path, suffix: &str) -> PathBuf {
    let mut name = database_path.as_os_str().to_os_string();
    name.push(suffix);
    PathBuf::from(name)
}

pub fn open(data_dir: &Path) -> Result<Connection, AppError> {
    paths::ensure_private_dir(data_dir, "Yappy data directory cannot be a symbolic link.")?;

    let database_path = paths::database_path(data_dir);
    paths::reject_symlink(
        &database_path,
        "Yappy database files cannot be symbolic links.",
    )?;
    for suffix in ["-wal", "-shm"] {
        paths::reject_symlink(
            &sidecar_path(&database_path, suffix),
            "Yappy database files cannot be symbolic links.",
        )?;
    }

    let connection = Connection::open(&database_path)?;
    connection.busy_timeout(Duration::from_millis(5000))?;
    paths::set_private_file_permissions(&database_path)?;

    let _: String = connection.query_row("PRAGMA journal_mode = WAL", [], |row| row.get(0))?;
    connection.execute_batch(
        "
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
        ",
    )?;

    // Older databases tied generations to voices with a foreign key; drop it so
    // deleting an uploaded voice keeps its already-generated renders playable.
    let generations_schema: Option<String> = connection
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'generations'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    if generations_schema.is_some_and(|sql| sql.to_uppercase().contains("REFERENCES")) {
        connection.execute_batch(
            "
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
            ",
        )?;
    }

    {
        let mut insert_preset = connection.prepare(
            "INSERT OR IGNORE INTO voices (id, name, source_path, tensor_path, created_at)
             VALUES (?1, ?2, ?3, ?4, 0)",
        )?;
        for seed in presets::seed_rows() {
            let preset_ref = format!("preset:{}", seed.cli_voice);
            insert_preset.execute(params![seed.id, seed.name, preset_ref, preset_ref])?;
        }
    }

    for suffix in ["-wal", "-shm"] {
        let sidecar = sidecar_path(&database_path, suffix);
        if sidecar.exists() {
            paths::set_private_file_permissions(&sidecar)?;
        }
    }

    Ok(connection)
}

pub fn list_voices(connection: &Connection) -> Result<Vec<VoiceDto>, AppError> {
    let mut statement = connection.prepare(
        "SELECT id, name, created_at
         FROM voices
         WHERE source_path NOT LIKE 'preset:%'
         ORDER BY created_at DESC, id DESC",
    )?;
    let rows = statement.query_map([], |row| {
        Ok(VoiceDto {
            id: row.get(0)?,
            name: row.get(1)?,
            created_at: row.get(2)?,
        })
    })?;
    let voices = rows.collect::<Result<Vec<_>, _>>()?;
    Ok(voices)
}

pub fn list_generations(connection: &Connection) -> Result<Vec<GenerationDto>, AppError> {
    let mut statement = connection.prepare(
        "SELECT id, text, voice_id, voice_name, created_at, output_path
         FROM generations
         ORDER BY created_at DESC, id DESC",
    )?;
    let rows = statement.query_map([], |row| {
        Ok(GenerationDto {
            id: row.get(0)?,
            text: row.get(1)?,
            voice_id: row.get(2)?,
            voice_name: row.get(3)?,
            created_at: row.get(4)?,
            audio_path: row.get(5)?,
        })
    })?;
    let generations = rows.collect::<Result<Vec<_>, _>>()?;
    Ok(generations)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn insert_voice_row(connection: &Connection, id: &str, name: &str, created_at: i64) {
        connection
            .execute(
                "INSERT INTO voices (id, name, source_path, tensor_path, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    id,
                    name,
                    format!("/tmp/{id}.wav"),
                    format!("/tmp/{id}.safetensors"),
                    created_at
                ],
            )
            .expect("insert voice");
    }

    fn insert_generation_row(
        connection: &Connection,
        id: &str,
        voice_id: &str,
        voice_name: &str,
        created_at: i64,
    ) {
        connection
            .execute(
                "INSERT INTO generations (id, text, voice_id, voice_name, output_path, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    id,
                    format!("Text for {id}"),
                    voice_id,
                    voice_name,
                    format!("/tmp/{id}.wav"),
                    created_at
                ],
            )
            .expect("insert generation");
    }

    #[test]
    fn creates_schema_pragmas_and_preset_rows_privately() {
        let directory = tempfile::tempdir().expect("temp");
        let connection = open(directory.path()).expect("open");

        let journal_mode: String = connection
            .query_row("PRAGMA journal_mode", [], |row| row.get(0))
            .expect("journal mode");
        assert_eq!(journal_mode.to_ascii_lowercase(), "wal");
        let foreign_keys: i64 = connection
            .query_row("PRAGMA foreign_keys", [], |row| row.get(0))
            .expect("foreign keys");
        assert_eq!(foreign_keys, 1);

        let tables: Vec<String> = {
            let mut statement = connection
                .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
                .expect("prepare tables");
            let rows = statement
                .query_map([], |row| row.get(0))
                .expect("query tables");
            rows.collect::<Result<_, _>>().expect("tables")
        };
        assert!(tables.contains(&"voices".to_string()));
        assert!(tables.contains(&"generations".to_string()));
        let index_exists: Option<String> = connection
            .query_row(
                "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'generations_created_at_idx'",
                [],
                |row| row.get(0),
            )
            .optional()
            .expect("index");
        assert_eq!(index_exists.as_deref(), Some("generations_created_at_idx"));

        let preset_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM voices WHERE source_path LIKE 'preset:%'",
                [],
                |row| row.get(0),
            )
            .expect("preset count");
        assert_eq!(preset_count as usize, presets::seed_rows().len());
        let alba: (String, String, String, i64) = connection
            .query_row(
                "SELECT name, source_path, tensor_path, created_at FROM voices WHERE id = 'preset:alba'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .expect("alba preset");
        assert_eq!(
            alba,
            (
                "Alba".to_string(),
                "preset:alba".to_string(),
                "preset:alba".to_string(),
                0
            )
        );
        assert!(list_voices(&connection).expect("voices").is_empty());

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let directory_mode = std::fs::metadata(directory.path())
                .expect("data dir")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(directory_mode, 0o700);
            let database_path = paths::database_path(directory.path());
            let database_mode = std::fs::metadata(&database_path)
                .expect("database")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(database_mode, 0o600);
            for suffix in ["-wal", "-shm"] {
                let sidecar = sidecar_path(&database_path, suffix);
                if sidecar.exists() {
                    let mode = std::fs::metadata(&sidecar)
                        .expect("sidecar")
                        .permissions()
                        .mode()
                        & 0o777;
                    assert_eq!(mode, 0o600, "{}", sidecar.display());
                }
            }
        }
    }

    #[test]
    fn lists_records_newest_first_with_id_tiebreak() {
        let directory = tempfile::tempdir().expect("temp");
        let connection = open(directory.path()).expect("open");
        insert_voice_row(&connection, "voice-a", "Older A", 100);
        insert_voice_row(&connection, "voice-z", "Older Z", 100);
        insert_voice_row(&connection, "voice-new", "Newest", 200);
        insert_generation_row(&connection, "gen-a", "voice-a", "Older A", 100);
        insert_generation_row(&connection, "gen-z", "voice-z", "Older Z", 100);
        insert_generation_row(&connection, "gen-new", "voice-new", "Newest", 200);

        let voices = list_voices(&connection).expect("voices");
        assert_eq!(
            voices,
            vec![
                VoiceDto {
                    id: "voice-new".into(),
                    name: "Newest".into(),
                    created_at: 200
                },
                VoiceDto {
                    id: "voice-z".into(),
                    name: "Older Z".into(),
                    created_at: 100
                },
                VoiceDto {
                    id: "voice-a".into(),
                    name: "Older A".into(),
                    created_at: 100
                }
            ]
        );

        let generations = list_generations(&connection).expect("generations");
        assert_eq!(
            generations
                .iter()
                .map(|row| row.id.as_str())
                .collect::<Vec<_>>(),
            vec!["gen-new", "gen-z", "gen-a"]
        );
        assert_eq!(generations[0].voice_id, "voice-new");
        assert_eq!(generations[0].audio_path, "/tmp/gen-new.wav");
        assert_eq!(generations[1].voice_name, "Older Z");
    }

    #[test]
    fn reopens_existing_database_without_duplicating_presets() {
        let directory = tempfile::tempdir().expect("temp");
        {
            let connection = open(directory.path()).expect("open");
            insert_voice_row(&connection, "voice-1", "Keep me", 123);
            insert_generation_row(&connection, "gen-1", "voice-1", "Keep me", 456);
        }
        let connection = open(directory.path()).expect("reopen");
        let preset_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM voices WHERE source_path LIKE 'preset:%'",
                [],
                |row| row.get(0),
            )
            .expect("preset count");
        assert_eq!(preset_count as usize, presets::seed_rows().len());
        assert_eq!(list_voices(&connection).expect("voices").len(), 1);
        assert_eq!(list_generations(&connection).expect("gens")[0].id, "gen-1");
    }

    #[test]
    fn migrates_legacy_generations_foreign_key() {
        let directory = tempfile::tempdir().expect("temp");
        let database_path = paths::database_path(directory.path());
        {
            let legacy = Connection::open(&database_path).expect("legacy open");
            legacy
                .execute_batch(
                    "
                    CREATE TABLE voices (
                      id TEXT PRIMARY KEY,
                      name TEXT NOT NULL,
                      source_path TEXT NOT NULL,
                      tensor_path TEXT NOT NULL,
                      created_at INTEGER NOT NULL
                    );
                    CREATE TABLE generations (
                      id TEXT PRIMARY KEY,
                      text TEXT NOT NULL,
                      voice_id TEXT NOT NULL REFERENCES voices(id),
                      voice_name TEXT NOT NULL,
                      output_path TEXT NOT NULL,
                      created_at INTEGER NOT NULL
                    );
                    INSERT INTO voices (id, name, source_path, tensor_path, created_at)
                      VALUES ('v1', 'Old', '/tmp/v1.wav', '/tmp/v1.safetensors', 5);
                    INSERT INTO generations (id, text, voice_id, voice_name, output_path, created_at)
                      VALUES ('g1', 'Kept render', 'v1', 'Old', '/tmp/g1.wav', 9);
                    ",
                )
                .expect("legacy schema");
        }

        let connection = open(directory.path()).expect("open migrated");
        let schema: String = connection
            .query_row(
                "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'generations'",
                [],
                |row| row.get(0),
            )
            .expect("generations schema");
        assert!(!schema.to_uppercase().contains("REFERENCES"));
        let foreign_keys: i64 = connection
            .query_row("PRAGMA foreign_keys", [], |row| row.get(0))
            .expect("foreign keys");
        assert_eq!(foreign_keys, 1);
        let generations = list_generations(&connection).expect("generations");
        assert_eq!(generations.len(), 1);
        assert_eq!(generations[0].id, "g1");
        assert_eq!(generations[0].text, "Kept render");

        connection
            .execute(
                "INSERT INTO generations (id, text, voice_id, voice_name, output_path, created_at)
                 VALUES ('g2', 'Orphaned render', 'deleted-voice', 'Gone', '/tmp/g2.wav', 10)",
                [],
            )
            .expect("foreign key dropped");
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlinked_data_directory() {
        let real_directory = tempfile::tempdir().expect("real");
        let parent = tempfile::tempdir().expect("parent");
        let linked = parent.path().join("linked-data");
        std::os::unix::fs::symlink(real_directory.path(), &linked).expect("symlink");
        let error = open(&linked).expect_err("symlink should fail");
        assert_eq!(
            error.detail_message(),
            "Yappy data directory cannot be a symbolic link."
        );
    }

    #[cfg(unix)]
    #[test]
    fn refuses_dangling_database_symlink() {
        let directory = tempfile::tempdir().expect("temp");
        let outside = tempfile::tempdir().expect("outside");
        let target = outside.path().join("external.sqlite");
        std::os::unix::fs::symlink(&target, paths::database_path(directory.path()))
            .expect("symlink");
        let error = open(directory.path()).expect_err("symlink should fail");
        assert_eq!(
            error.detail_message(),
            "Yappy database files cannot be symbolic links."
        );
        assert!(!target.exists());
    }

    #[test]
    fn inserts_finds_and_deletes_voices_and_generations() {
        let directory = tempfile::tempdir().expect("temp");
        let connection = open(directory.path()).expect("open");
        let voice = VoiceRecord {
            id: "voice-1".into(),
            name: "Voice".into(),
            source_path: "/tmp/source.wav".into(),
            tensor_path: "/tmp/voice.safetensors".into(),
            created_at: 100,
        };
        insert_voice(&connection, &voice).expect("insert voice");
        assert_eq!(
            find_voice(&connection, "voice-1").expect("find"),
            Some(voice.clone())
        );
        assert_eq!(find_voice(&connection, "missing").expect("missing"), None);

        let generation = GenerationRecord {
            id: "gen-1".into(),
            text: "Hello".into(),
            voice_id: "voice-1".into(),
            voice_name: "Voice".into(),
            output_path: "/tmp/render.wav".into(),
            created_at: 200,
        };
        insert_generation(&connection, &generation).expect("insert generation");
        assert_eq!(
            find_generation(&connection, "gen-1").expect("find"),
            Some(generation)
        );
        assert_eq!(
            find_generation(&connection, "missing").expect("missing"),
            None
        );

        assert!(delete_generation(&connection, "gen-1").expect("delete generation"));
        assert!(!delete_generation(&connection, "gen-1").expect("delete again"));
        assert!(delete_voice(&connection, "voice-1").expect("delete voice"));
        assert!(!delete_voice(&connection, "voice-1").expect("delete again"));
    }
}
