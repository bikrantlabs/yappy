use serde::Serialize;

#[derive(Debug, Serialize, PartialEq)]
pub struct PresetDto {
    pub id: String,
    pub name: String,
}

const PRESETS: &[(&str, &str)] = &[
    ("alba", "Alba"),
    ("anna", "Anna"),
    ("azelma", "Azelma"),
    ("bill_boerst", "Bill Boerst"),
    ("caro_davy", "Caro Davy"),
    ("charles", "Charles"),
    ("cosette", "Cosette"),
    ("eponine", "Eponine"),
    ("eve", "Eve"),
    ("fantine", "Fantine"),
    ("george", "George"),
    ("jane", "Jane"),
    ("jean", "Jean"),
    ("javert", "Javert"),
    ("marius", "Marius"),
    ("mary", "Mary"),
    ("michael", "Michael"),
    ("paul", "Paul"),
    ("peter_yearsley", "Peter Yearsley"),
    ("stuart_bell", "Stuart Bell"),
    ("vera", "Vera"),
];

#[derive(Debug, PartialEq)]
pub struct PresetSeed {
    pub id: String,
    pub name: String,
    pub cli_voice: &'static str,
}

pub fn presets() -> Vec<PresetDto> {
    PRESETS
        .iter()
        .map(|(cli, name)| PresetDto {
            id: format!("preset:{cli}"),
            name: (*name).to_string(),
        })
        .collect()
}

pub fn seed_rows() -> Vec<PresetSeed> {
    PRESETS
        .iter()
        .map(|(cli, name)| PresetSeed {
            id: format!("preset:{cli}"),
            name: (*name).to_string(),
            cli_voice: cli,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn extract<'a>(line: &'a str, key: &str) -> Option<&'a str> {
        let marker = format!("{key}: \"");
        let start = line.find(&marker)? + marker.len();
        let rest = &line[start..];
        let end = rest.find('"')?;
        Some(&rest[..end])
    }

    #[test]
    fn preset_list_matches_the_ui_source() {
        let source = std::fs::read_to_string(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../lib/tts/presets.ts"
        ))
        .expect("read UI presets");
        let expected: Vec<(String, String, String)> = source
            .lines()
            .filter_map(|line| {
                Some((
                    extract(line, "id")?.to_string(),
                    extract(line, "name")?.to_string(),
                    extract(line, "cliVoice")?.to_string(),
                ))
            })
            .collect();

        assert!(!expected.is_empty());
        let dto_pairs: Vec<(String, String)> = presets()
            .into_iter()
            .map(|preset| (preset.id, preset.name))
            .collect();
        let expected_pairs: Vec<(String, String)> = expected
            .iter()
            .map(|(id, name, _)| (id.clone(), name.clone()))
            .collect();
        assert_eq!(dto_pairs, expected_pairs);

        let seeds: Vec<(String, String, String)> = seed_rows()
            .into_iter()
            .map(|seed| (seed.id, seed.name, seed.cli_voice.to_string()))
            .collect();
        assert_eq!(seeds, expected);
    }
}
