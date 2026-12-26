use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

fn default_true() -> bool {
    true
}

fn default_text_color() -> String {
    "#FFFFFF".to_string()
}

fn default_bg_color() -> String {
    "#000000".to_string()
}

fn default_font_size() -> u32 {
    22
}

fn default_bg_opacity() -> f32 {
    0.75
}

fn default_orig_text_color() -> String {
    "#E5E7EB".to_string()
}

fn default_orig_font_size() -> u32 {
    17
}

fn default_orig_bg_opacity() -> f32 {
    0.65
}

fn default_pos_x() -> f32 {
    50.0
}

fn default_vi_pos_y() -> f32 {
    86.0
}

fn default_orig_pos_y() -> f32 {
    75.0
}

fn default_sidebar_position() -> String {
    "right".to_string()
}

fn default_target_lang() -> String {
    "vi".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubtitleSettings {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_target_lang")]
    pub target_lang: String,
    #[serde(default = "default_true")]
    pub bilingual: bool,
    #[serde(default = "default_true")]
    pub sidebar_bilingual: bool,
    #[serde(default)]
    pub sidebar_highlight_orig: bool,
    #[serde(default = "default_sidebar_position")]
    pub sidebar_position: String,
    #[serde(default)]
    pub sidebar_open: bool,
    #[serde(default = "default_text_color")]
    pub text_color: String,
    #[serde(default = "default_font_size")]
    pub font_size: u32,
    #[serde(default = "default_bg_color")]
    pub bg_color: String,
    #[serde(default = "default_bg_opacity")]
    pub bg_opacity: f32,
    #[serde(default = "default_pos_x")]
    pub vi_x_pct: f32,
    #[serde(default = "default_vi_pos_y")]
    pub vi_y_pct: f32,
    #[serde(default = "default_orig_text_color")]
    pub orig_text_color: String,
    #[serde(default = "default_orig_font_size")]
    pub orig_font_size: u32,
    #[serde(default = "default_bg_color")]
    pub orig_bg_color: String,
    #[serde(default = "default_orig_bg_opacity")]
    pub orig_bg_opacity: f32,
    #[serde(default = "default_pos_x")]
    pub orig_x_pct: f32,
    #[serde(default = "default_orig_pos_y")]
    pub orig_y_pct: f32,
}

impl Default for SubtitleSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            target_lang: default_target_lang(),
            bilingual: true,
            sidebar_bilingual: true,
            sidebar_highlight_orig: false,
            sidebar_position: default_sidebar_position(),
            sidebar_open: false,
            text_color: default_text_color(),
            font_size: default_font_size(),
            bg_color: default_bg_color(),
            bg_opacity: default_bg_opacity(),
            vi_x_pct: default_pos_x(),
            vi_y_pct: default_vi_pos_y(),
            orig_text_color: default_orig_text_color(),
            orig_font_size: default_orig_font_size(),
            orig_bg_color: default_bg_color(),
            orig_bg_opacity: default_orig_bg_opacity(),
            orig_x_pct: default_pos_x(),
            orig_y_pct: default_orig_pos_y(),
        }
    }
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
    #[serde(default)]
    pub subtitle: SubtitleSettings,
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
            subtitle: SubtitleSettings::default(),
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
