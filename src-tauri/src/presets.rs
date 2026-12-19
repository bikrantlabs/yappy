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

pub fn presets() -> Vec<PresetDto> {
    PRESETS
        .iter()
        .map(|(cli, name)| PresetDto {
            id: format!("preset:{cli}"),
            name: (*name).to_string(),
        })
        .collect()
}
