//! The hub's settings (hub.json) and the status the webview shows.

use serde::{Deserialize, Serialize};

use crate::error::{CommandError, CommandResult};

const PROVIDERS: [&str; 3] = ["groq", "google", "ollama"];

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelSlot {
    pub(super) provider: String,
    pub(super) model: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HubConfig {
    pub(super) enabled: bool,
    pub(super) port: u16,
    pub(super) extraction: Option<ModelSlot>,
    pub(super) analysis: Option<ModelSlot>,
    pub(super) embedding: Option<ModelSlot>,
}

impl Default for HubConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            port: 8787,
            extraction: None,
            analysis: None,
            embedding: None,
        }
    }
}

impl HubConfig {
    pub(super) fn validate(&self) -> CommandResult<()> {
        if self.port < 1024 {
            return Err(CommandError::new(
                "hub_invalid_config",
                "Port must be 1024 or higher",
            ));
        }
        for slot in [&self.extraction, &self.analysis, &self.embedding]
            .into_iter()
            .flatten()
        {
            let model_ok = !slot.model.is_empty()
                && slot.model.len() <= 200
                && !slot.model.chars().any(char::is_control);
            if !PROVIDERS.contains(&slot.provider.as_str()) || !model_ok {
                return Err(CommandError::new(
                    "hub_invalid_config",
                    "Unknown model setting",
                ));
            }
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    Off,
    Starting,
    Running,
    Restarting,
    Failed,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HubStatus {
    pub(super) phase: Phase,
    pub(super) config: HubConfig,
    pub(super) data_folder: String,
    pub(super) has_data: bool,
    pub(super) restarts: u32,
    /// Why it stopped trying: `hub_port_in_use`, `hub_crashed`, `hub_program_missing`, …
    pub(super) error: Option<&'static str>,
    /// How its data is kept, once the running hub has said so.
    pub(super) data: Option<super::DataState>,
    /// The hub's recent log lines, which hold IDs, counts and durations, never entries.
    pub(super) logs: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn checks_the_config() {
        let mut config = HubConfig::default();
        assert!(config.validate().is_ok());
        config.extraction = Some(ModelSlot {
            provider: "ollama".into(),
            model: "granite4.2:3b".into(),
        });
        assert!(config.validate().is_ok());
        config.extraction = Some(ModelSlot {
            provider: "openai".into(),
            model: "x".into(),
        });
        assert_eq!(config.validate().unwrap_err().code, "hub_invalid_config");
        config.extraction = None;
        config.port = 80;
        assert_eq!(config.validate().unwrap_err().code, "hub_invalid_config");
    }
}
