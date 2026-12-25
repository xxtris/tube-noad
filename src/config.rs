use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub adblock_enabled: bool,
    pub sponsorblock_enabled: bool,
    pub hide_shorts: bool,
    #[serde(default = "default_true")]
    pub ad_tracking_enabled: bool,
    #[serde(default = "default_true")]
    pub hybrid_player_enabled: bool,
    pub sponsorblock_categories: Vec<String>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            adblock_enabled: true,
            sponsorblock_enabled: true,
            hide_shorts: false,
            ad_tracking_enabled: true,
            hybrid_player_enabled: true,
            sponsorblock_categories: vec![
                "sponsor".to_string(),
                "selfpromo".to_string(),
                "interaction".to_string(),
                "intro".to_string(),
                "outro".to_string(),
            ],
        }
    }
}

impl AppConfig {
    pub fn config_path() -> PathBuf {
        let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
        base.join("tubenoad").join("config.json")
    }

    pub fn load() -> Self {
        let path = Self::config_path();
        if let Ok(content) = fs::read_to_string(&path) {
            if let Ok(cfg) = serde_json::from_str::<Self>(&content) {
                return cfg;
            }
        }
        let default_cfg = Self::default();
        let _ = default_cfg.save();
        default_cfg
    }

    pub fn save(&self) -> std::io::Result<()> {
        let path = Self::config_path();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let json = serde_json::to_string_pretty(self).unwrap_or_else(|_| "{}".to_string());
        fs::write(path, json)
    }
}
