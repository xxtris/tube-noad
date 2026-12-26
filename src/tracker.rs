use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_LOG_BYTES: u64 = 2 * 1024 * 1024; // 2 MB rotation threshold

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdEventPayload {
    pub event_type: String,
    #[serde(default)]
    pub video_id: Option<String>,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub detail: Option<String>,
    #[serde(default)]
    pub player_classes: Option<String>,
    #[serde(default)]
    pub delay_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredAdEvent {
    ts_unix_ms: u128,
    app_version: &'static str,
    os: &'static str,
    #[serde(flatten)]
    payload: AdEventPayload,
}

#[derive(Clone)]
pub struct AdTracker {
    log_path: PathBuf,
}

impl AdTracker {
    pub fn new() -> Self {
        let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
        let log_path = base.join("tubenoad").join("ad_events.jsonl");
        Self { log_path }
    }

    #[cfg(test)]
    pub fn with_path(log_path: PathBuf) -> Self {
        Self { log_path }
    }

    #[allow(dead_code)]
    pub fn log_path(&self) -> &PathBuf {
        &self.log_path
    }

    pub fn record(&self, payload: AdEventPayload) -> std::io::Result<()> {
        if let Some(parent) = self.log_path.parent() {
            fs::create_dir_all(parent)?;
        }

        if let Ok(meta) = fs::metadata(&self.log_path) {
            if meta.len() >= MAX_LOG_BYTES {
                let backup = self.log_path.with_extension("jsonl.old");
                let _ = fs::rename(&self.log_path, backup);
            }
        }

        let ts_unix_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);

        let record = StoredAdEvent {
            ts_unix_ms,
            app_version: env!("CARGO_PKG_VERSION"),
            os: std::env::consts::OS,
            payload,
        };

        let line = serde_json::to_string(&record).unwrap_or_else(|_| "{}".to_string());
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.log_path)?;
        writeln!(file, "{}", line)?;
        Ok(())
    }

    pub fn clear(&self) -> std::io::Result<()> {
        if self.log_path.exists() {
            fs::write(&self.log_path, "")?;
        }
        Ok(())
    }

    pub fn open_in_os(&self) {
        if !self.log_path.exists() {
            if let Some(parent) = self.log_path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let _ = fs::write(&self.log_path, "");
        }

        #[cfg(target_os = "macos")]
        {
            let _ = std::process::Command::new("open")
                .arg(&self.log_path)
                .spawn();
        }

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let _ = std::process::Command::new("rundll32")
                .args([
                    "url.dll,FileProtocolHandler",
                    &self.log_path.to_string_lossy(),
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_and_clears_jsonl_events() {
        let path = std::env::temp_dir().join("tubenoad_test_ad_events.jsonl");
        let _ = fs::remove_file(&path);
        let tracker = AdTracker::with_path(path.clone());

        tracker
            .record(AdEventPayload {
                event_type: "ad_shown".to_string(),
                video_id: Some("SNES5Y-tYxM".to_string()),
                url: Some("https://www.youtube.com/watch?v=SNES5Y-tYxM".to_string()),
                detail: Some("matched=.ytp-ad-player-overlay".to_string()),
                player_classes: Some("ad-showing".to_string()),
                delay_ms: None,
            })
            .expect("record should succeed");

        let contents = fs::read_to_string(&path).expect("log file must exist");
        let line = contents.lines().next().expect("should have 1 line");
        let parsed: serde_json::Value = serde_json::from_str(line).expect("must be valid JSON");
        assert_eq!(parsed["event_type"], "ad_shown");
        assert_eq!(parsed["video_id"], "SNES5Y-tYxM");

        tracker.clear().expect("clear should succeed");
        assert_eq!(fs::read_to_string(&path).unwrap(), "");
        let _ = fs::remove_file(&path);
    }
}
