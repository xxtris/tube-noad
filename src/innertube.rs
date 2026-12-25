use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::RwLock;

const IOS_USER_AGENT: &str =
    "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)";
const IOS_CLIENT_VERSION: &str = "20.10.4";
const CACHE_TTL: Duration = Duration::from_secs(30 * 60);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaTrack {
    pub label: String,
    pub height: u32,
    pub fps: u32,
    pub bitrate: u64,
    pub mime_type: String,
    pub init_range: [u64; 2],
    pub index_range: [u64; 2],
    pub content_length: u64,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaptionTrack {
    pub label: String,
    pub lang: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HybridStreamInfo {
    pub video_id: String,
    pub title: String,
    pub duration_secs: f64,
    pub audio_track: MediaTrack,
    pub video_tracks: Vec<MediaTrack>,
    #[serde(default)]
    pub caption_tracks: Vec<CaptionTrack>,
}

struct CachedStream {
    fetched_at: Instant,
    info: Option<HybridStreamInfo>,
}

struct ProxyEntry {
    upstream_url: String,
}

pub struct ProxiedSegment {
    pub status: u16,
    pub body: Vec<u8>,
}

#[derive(Clone)]
pub struct InnerTubeClient {
    http: reqwest::Client,
    cache: Arc<RwLock<HashMap<String, CachedStream>>>,
    proxy_routes: Arc<RwLock<HashMap<String, ProxyEntry>>>,
    next_route_id: Arc<AtomicU64>,
}

impl InnerTubeClient {
    pub fn new() -> Self {
        let http = reqwest::Client::builder()
            .user_agent(IOS_USER_AGENT)
            .timeout(Duration::from_secs(15))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            http,
            cache: Arc::new(RwLock::new(HashMap::new())),
            proxy_routes: Arc::new(RwLock::new(HashMap::new())),
            next_route_id: Arc::new(AtomicU64::new(1)),
        }
    }

    async fn register_stream_id(&self, upstream_url: String) -> String {
        let id = self.next_route_id.fetch_add(1, Ordering::Relaxed).to_string();
        {
            let mut guard = self.proxy_routes.write().await;
            if guard.len() > 256 {
                guard.clear();
            }
            guard.insert(id.clone(), ProxyEntry { upstream_url });
        }
        id
    }

    pub async fn fetch_proxied_range(&self, id: &str, range: Option<&str>) -> Option<ProxiedSegment> {
        let upstream_url = {
            let guard = self.proxy_routes.read().await;
            guard.get(id)?.upstream_url.clone()
        };

        // Retry up to 3 times to survive transient googlevideo HTTP/2 resets or timeouts
        for attempt in 0..3 {
            let mut req = self
                .http
                .get(&upstream_url)
                .header("User-Agent", IOS_USER_AGENT);
            if let Some(r) = range {
                req = req.header("Range", r);
            }

            if let Ok(resp) = req.send().await {
                let status = resp.status().as_u16();
                if status == 200 || status == 206 {
                    if let Ok(bytes) = resp.bytes().await {
                        return Some(ProxiedSegment {
                            status,
                            body: bytes.to_vec(),
                        });
                    }
                } else if status == 403 || status == 416 {
                    return Some(ProxiedSegment {
                        status,
                        body: Vec::new(),
                    });
                }
            }

            if attempt < 2 {
                tokio::time::sleep(Duration::from_millis(250 * (attempt as u64 + 1))).await;
            }
        }

        None
    }

    pub async fn fetch_stream(&self, video_id: &str) -> Option<HybridStreamInfo> {
        {
            let guard = self.cache.read().await;
            if let Some(entry) = guard.get(video_id) {
                if entry.fetched_at.elapsed() < CACHE_TTL {
                    return entry.info.clone();
                }
            }
        }

        let body = json!({
            "videoId": video_id,
            "context": {
                "client": {
                    "clientName": "IOS",
                    "clientVersion": IOS_CLIENT_VERSION,
                    "deviceMake": "Apple",
                    "deviceModel": "iPhone16,2",
                    "osName": "iPhone",
                    "osVersion": "18.3.2.22D82",
                    "hl": "vi",
                    "gl": "VN"
                }
            },
            "contentCheckOk": true,
            "racyCheckOk": true
        });

        let raw_info = match self
            .http
            .post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
            .header("Content-Type", "application/json")
            .header("X-YouTube-Client-Name", "5")
            .header("X-YouTube-Client-Version", IOS_CLIENT_VERSION)
            .json(&body)
            .send()
            .await
        {
            Ok(resp) if resp.status().is_success() => {
                match resp.json::<serde_json::Value>().await {
                    Ok(val) => parse_innertube_response(video_id, &val),
                    Err(_) => None,
                }
            }
            _ => None,
        };

        let result = if let Some(mut info) = raw_info {
            info.audio_track.url = self.register_stream_id(info.audio_track.url).await;
            for track in &mut info.video_tracks {
                track.url = self.register_stream_id(track.url.clone()).await;
            }
            for cap in &mut info.caption_tracks {
                let vtt_url = if cap.url.contains("fmt=") {
                    cap.url.clone()
                } else if cap.url.contains('?') {
                    format!("{}&fmt=vtt", cap.url)
                } else {
                    format!("{}?fmt=vtt", cap.url)
                };
                cap.url = self.register_stream_id(vtt_url).await;
            }
            Some(info)
        } else {
            None
        };

        {
            let mut guard = self.cache.write().await;
            guard.retain(|_, v| v.fetched_at.elapsed() < CACHE_TTL);
            if guard.len() >= 64 {
                guard.clear();
            }
            guard.insert(
                video_id.to_string(),
                CachedStream {
                    fetched_at: Instant::now(),
                    info: result.clone(),
                },
            );
        }

        result
    }
}

fn parse_range(fmt: &serde_json::Value, key: &str) -> Option<[u64; 2]> {
    let r = fmt.get(key)?;
    let start = r.get("start")?.as_str()?.parse::<u64>().ok()?;
    let end = r.get("end")?.as_str()?.parse::<u64>().ok()?;
    if end >= start {
        Some([start, end])
    } else {
        None
    }
}

pub fn parse_innertube_response(
    video_id: &str,
    data: &serde_json::Value,
) -> Option<HybridStreamInfo> {
    let status = data
        .get("playabilityStatus")
        .and_then(|s| s.get("status"))
        .and_then(|v| v.as_str())?;
    if status != "OK" {
        return None;
    }

    let details = data.get("videoDetails");
    let is_live = details
        .and_then(|d| d.get("isLive"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let is_live_content = details
        .and_then(|d| d.get("isLiveContent"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    if is_live && is_live_content {
        return None;
    }

    let title = details
        .and_then(|d| d.get("title"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let duration_secs = details
        .and_then(|d| d.get("lengthSeconds"))
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(0.0);

    let adaptive = data
        .get("streamingData")
        .and_then(|s| s.get("adaptiveFormats"))
        .and_then(|a| a.as_array())?;

    let mut best_audio: Option<(bool, MediaTrack)> = None;
    let mut video_by_height: HashMap<u32, (bool, MediaTrack)> = HashMap::new();

    for fmt in adaptive {
        let Some(url) = fmt.get("url").and_then(|v| v.as_str()) else {
            continue;
        };
        let mime = fmt.get("mimeType").and_then(|v| v.as_str()).unwrap_or("");
        let bitrate = fmt.get("bitrate").and_then(|v| v.as_u64()).unwrap_or(0);
        let Some(init_range) = parse_range(fmt, "initRange") else {
            continue;
        };
        let Some(index_range) = parse_range(fmt, "indexRange") else {
            continue;
        };
        let content_length = fmt
            .get("contentLength")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(0);

        if mime.starts_with("audio/mp4") {
            let is_default = fmt
                .get("audioTrack")
                .and_then(|t| t.get("audioIsDefault"))
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let candidate = MediaTrack {
                label: "audio".to_string(),
                height: 0,
                fps: 0,
                bitrate,
                mime_type: mime.to_string(),
                init_range,
                index_range,
                content_length,
                url: url.to_string(),
            };
            let better = match &best_audio {
                None => true,
                Some((cur_def, cur_track)) => {
                    (is_default && !*cur_def)
                        || (is_default == *cur_def && candidate.bitrate > cur_track.bitrate)
                }
            };
            if better {
                best_audio = Some((is_default, candidate));
            }
        } else if mime.starts_with("video/mp4") {
            let height = fmt.get("height").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
            if height < 240 {
                continue;
            }
            let fps = fmt.get("fps").and_then(|v| v.as_u64()).unwrap_or(30) as u32;
            let is_avc1 = mime.contains("avc1");
            let label = fmt
                .get("qualityLabel")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("{}p", height));

            let candidate = MediaTrack {
                label,
                height,
                fps,
                bitrate,
                mime_type: mime.to_string(),
                init_range,
                index_range,
                content_length,
                url: url.to_string(),
            };

            let replace = match video_by_height.get(&height) {
                None => true,
                Some((cur_avc1, cur_track)) => {
                    (is_avc1 && !*cur_avc1)
                        || (is_avc1 == *cur_avc1 && candidate.bitrate > cur_track.bitrate)
                }
            };
            if replace {
                video_by_height.insert(height, (is_avc1, candidate));
            }
        }
    }

    let audio_track = best_audio?.1;
    let mut video_tracks: Vec<MediaTrack> =
        video_by_height.into_values().map(|(_, t)| t).collect();
    if video_tracks.is_empty() {
        return None;
    }
    video_tracks.sort_by(|a, b| b.height.cmp(&a.height));

    let mut caption_tracks = Vec::new();
    if let Some(tracks) = data
        .get("captions")
        .and_then(|c| c.get("playerCaptionsTracklistRenderer"))
        .and_then(|r| r.get("captionTracks"))
        .and_then(|a| a.as_array())
    {
        for ct in tracks {
            let Some(url) = ct.get("baseUrl").and_then(|v| v.as_str()) else {
                continue;
            };
            let lang = ct
                .get("languageCode")
                .and_then(|v| v.as_str())
                .unwrap_or("und")
                .to_string();
            let label = ct
                .get("name")
                .and_then(|n| {
                    n.get("simpleText").and_then(|v| v.as_str()).or_else(|| {
                        n.get("runs")
                            .and_then(|r| r.as_array())
                            .and_then(|arr| arr.first())
                            .and_then(|f| f.get("text"))
                            .and_then(|v| v.as_str())
                    })
                })
                .unwrap_or(&lang)
                .to_string();
            caption_tracks.push(CaptionTrack {
                label,
                lang,
                url: url.to_string(),
            });
        }
    }

    Some(HybridStreamInfo {
        video_id: video_id.to_string(),
        title,
        duration_secs,
        audio_track,
        video_tracks,
        caption_tracks,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ios_adaptive_mp4_and_aac_streams() {
        let sample = json!({
            "playabilityStatus": { "status": "OK" },
            "videoDetails": { "title": "Test Video", "lengthSeconds": "154", "isLive": false },
            "streamingData": {
                "adaptiveFormats": [
                    {
                        "url": "https://rr1.googlevideo.com/video1080",
                        "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                        "height": 1080,
                        "fps": 30,
                        "bitrate": 2500000,
                        "qualityLabel": "1080p",
                        "initRange": { "start": "0", "end": "740" },
                        "indexRange": { "start": "741", "end": "1200" },
                        "contentLength": "50000000"
                    },
                    {
                        "url": "https://rr1.googlevideo.com/audio128",
                        "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"",
                        "bitrate": 130000,
                        "initRange": { "start": "0", "end": "630" },
                        "indexRange": { "start": "631", "end": "1050" },
                        "contentLength": "2500000"
                    }
                ]
            }
        });

        let info = parse_innertube_response("SNES5Y-tYxM", &sample).expect("must parse OK stream");
        assert_eq!(info.audio_track.url, "https://rr1.googlevideo.com/audio128");
        assert_eq!(info.audio_track.init_range, [0, 630]);
        assert_eq!(info.video_tracks.len(), 1);
        assert_eq!(info.video_tracks[0].height, 1080);
    }

    #[test]
    fn rejects_login_required_and_live_streams() {
        let login_req = json!({
            "playabilityStatus": { "status": "LOGIN_REQUIRED" }
        });
        assert!(parse_innertube_response("abc", &login_req).is_none());

        let live = json!({
            "playabilityStatus": { "status": "OK" },
            "videoDetails": { "isLive": true, "isLiveContent": true },
            "streamingData": { "adaptiveFormats": [] }
        });
        assert!(parse_innertube_response("live1", &live).is_none());
    }
}
