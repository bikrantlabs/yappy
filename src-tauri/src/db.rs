use std::path::Path;

use rusqlite::{Connection, Result};
use serde::Serialize;

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VoiceDto {
    pub id: String,
    pub name: String,
    pub created_at: i64,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GenerationDto {
    pub id: String,
    pub text: String,
    pub voice_id: String,
    pub voice_name: String,
    pub created_at: i64,
    pub audio_path: String,
}

pub fn open(data_dir: &Path) -> Result<Connection> {
    let connection = Connection::open(data_dir.join("yappy.sqlite"))?;
    connection.pragma_update(None, "query_only", true)?;
    Ok(connection)
}

pub fn list_voices(connection: &Connection) -> Result<Vec<VoiceDto>> {
    let mut statement =
        connection.prepare("SELECT id, name, created_at FROM voices ORDER BY created_at DESC")?;
    let rows = statement.query_map([], |row| {
        Ok(VoiceDto {
            id: row.get(0)?,
            name: row.get(1)?,
            created_at: row.get(2)?,
        })
    })?;
    rows.collect()
}

pub fn list_generations(connection: &Connection) -> Result<Vec<GenerationDto>> {
    let mut statement = connection.prepare(
        "SELECT id, text, voice_id, voice_name, created_at, output_path
         FROM generations ORDER BY created_at DESC",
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
    rows.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_connection() -> (tempfile::TempDir, Connection) {
        let directory = tempfile::tempdir().expect("temp directory");
        let connection = Connection::open(directory.path().join("yappy.sqlite")).expect("database");
        connection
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
                  voice_id TEXT NOT NULL,
                  voice_name TEXT NOT NULL,
                  output_path TEXT NOT NULL,
                  created_at INTEGER NOT NULL
                );
                ",
            )
            .expect("schema");
        (directory, connection)
    }

    #[test]
    fn lists_voices_and_generations_newest_first() {
        let (_directory, connection) = test_connection();
        connection
            .execute(
                "INSERT INTO voices (id, name, source_path, tensor_path, created_at)
                 VALUES ('v1', 'Older', '/tmp/a.wav', '/tmp/a.safetensors', 10)",
                [],
            )
            .expect("older voice");
        connection
            .execute(
                "INSERT INTO voices (id, name, source_path, tensor_path, created_at)
                 VALUES ('v2', 'Newer', '/tmp/b.wav', '/tmp/b.safetensors', 20)",
                [],
            )
            .expect("newer voice");
        connection
            .execute(
                "INSERT INTO generations (id, text, voice_id, voice_name, output_path, created_at)
                 VALUES ('g1', 'Older render', 'v1', 'Older', '/tmp/old.wav', 10)",
                [],
            )
            .expect("older generation");
        connection
            .execute(
                "INSERT INTO generations (id, text, voice_id, voice_name, output_path, created_at)
                 VALUES ('g2', 'Newer render', 'v2', 'Newer', '/tmp/new.wav', 20)",
                [],
            )
            .expect("newer generation");

        let voices = list_voices(&connection).expect("voices");
        assert_eq!(
            voices,
            vec![
                VoiceDto {
                    id: "v2".into(),
                    name: "Newer".into(),
                    created_at: 20
                },
                VoiceDto {
                    id: "v1".into(),
                    name: "Older".into(),
                    created_at: 10
                }
            ]
        );

        let generations = list_generations(&connection).expect("generations");
        assert_eq!(generations[0].id, "g2");
        assert_eq!(generations[0].audio_path, "/tmp/new.wav");
        assert_eq!(generations[1].id, "g1");
    }
}
