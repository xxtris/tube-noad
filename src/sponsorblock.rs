use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SponsorSegment {
    pub segment: Vec<f64>,
    #[serde(rename = "UUID")]
    pub uuid: String,
    pub category: String,
    #[serde(rename = "actionType", default)]
    pub action_type: String,
}

#[derive(Debug, Deserialize)]
struct HashPrefixVideoEntry {
    #[serde(rename = "videoID")]
    video_id: String,
    segments: Vec<SponsorSegment>,
}

#[derive(Clone)]
pub struct SponsorBlockClient {
    http: reqwest::Client,
    cache: Arc<RwLock<HashMap<String, Vec<SponsorSegment>>>>,
}

impl SponsorBlockClient {
    pub fn new() -> Self {
        let http = reqwest::Client::builder()
            .user_agent("tubenoad/0.1.0")
            .timeout(std::time::Duration::from_secs(6))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            http,
            cache: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub async fn clear_cache(&self) {
        self.cache.write().await.clear();
    }

    /// Fetch skip segments using SponsorBlock's privacy-preserving SHA-256 hash prefix API.
    pub async fn fetch_segments(
        &self,
        video_id: &str,
        categories: &[String],
    ) -> Vec<SponsorSegment> {
        if let Some(cached) = self.cache.read().await.get(video_id) {
            return cached.clone();
        }

        let mut hasher = Sha256::new();
        hasher.update(video_id.as_bytes());
        let hash_hex = hex::encode(hasher.finalize());
        let prefix = &hash_hex[..4];

        let categories_json = serde_json::to_string(categories).unwrap_or_else(|_| {
            r#"["sponsor","selfpromo","interaction","intro","outro"]"#.to_string()
        });

        let url = format!(
            "https://sponsor.ajay.app/api/skipSegments/{}?categories={}",
            prefix,
            urlencoding_minimal(&categories_json)
        );

        let segments = match self.http.get(&url).send().await {
            Ok(resp) if resp.status().is_success() => {
                match resp.json::<Vec<HashPrefixVideoEntry>>().await {
                    Ok(entries) => entries
                        .into_iter()
                        .find(|e| e.video_id == video_id)
                        .map(|e| {
                            e.segments
                                .into_iter()
                                .filter(|s| {
                                    (s.action_type.is_empty() || s.action_type == "skip")
                                        && s.segment.len() >= 2
                                        && s.segment[0].is_finite()
                                        && s.segment[1].is_finite()
                                        && s.segment[0] >= 0.0
                                        && s.segment[1] > s.segment[0]
                                })
                                .collect::<Vec<_>>()
                        })
                        .unwrap_or_default(),
                    Err(_) => Vec::new(),
                }
            }
            _ => Vec::new(),
        };

        {
            let mut guard = self.cache.write().await;
            if guard.len() >= 256 {
                guard.clear();
            }
            guard.insert(video_id.to_string(), segments.clone());
        }

        segments
    }
}

fn urlencoding_minimal(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_categories_json_safely() {
        let encoded = urlencoding_minimal(r#"["sponsor","intro"]"#);
        assert_eq!(encoded, "%5B%22sponsor%22%2C%22intro%22%5D");
    }
}

