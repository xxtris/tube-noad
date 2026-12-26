use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::RwLock;

const IOS_USER_AGENT: &str =
    "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)";
const IOS_CLIENT_VERSION: &str = "20.10.4";
const QUICK_FIRST_BATCH_SIZE: usize = 6;
const ROLLING_BATCH_SIZE: usize = 16;
const MAX_SENTENCE_DURATION_SEC: f64 = 5.5;
const MAX_GAP_SEC: f64 = 1.2;
const MAX_MEM_CACHE: usize = 16;
const MAX_DISK_CACHE_FILES: usize = 100;
const SUBTITLE_CACHE_VERSION: u8 = 5;
const GTX_SEP: &str = "\n===999===\n";
const DESKTOP_UA: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const BING_TOKEN_TTL_SECS: u64 = 15 * 60;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawCaptionCue {
    pub start_sec: f64,
    pub end_sec: f64,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranslatedCue {
    pub index: usize,
    pub start_sec: f64,
    pub end_sec: f64,
    pub original: String,
    pub translated: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubtitleUpdatePayload {
    #[serde(default)]
    pub cache_version: u8,
    pub video_id: String,
    pub status: String, // "loading" | "translating" | "ready" | "no_captions" | "error"
    pub message: String,
    pub source_lang: String,
    pub total_cues: usize,
    pub translated_count: usize,
    pub cues: Vec<TranslatedCue>,
}

#[derive(Debug, Clone)]
pub struct CaptionTrackMeta {
    pub lang: String,
    pub base_url: String,
    pub is_asr: bool,
}

#[derive(Debug, Clone)]
struct BingSession {
    fetched_at: std::time::Instant,
    ig: String,
    iid: String,
    key: String,
    token: String,
    counter: u32,
}

#[derive(Clone)]
pub struct SubtitleEngine {
    http: reqwest::Client,
    mem_cache: Arc<RwLock<HashMap<String, SubtitleUpdatePayload>>>,
    bing_session: Arc<RwLock<Option<BingSession>>>,
    cache_dir: PathBuf,
    active_job_id: Arc<AtomicU64>,
    priority_time_ms: Arc<AtomicU64>,
}

impl SubtitleEngine {
    pub fn new() -> Self {
        let http = reqwest::Client::builder()
            .user_agent(IOS_USER_AGENT)
            .timeout(Duration::from_secs(12))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
        let cache_dir = base.join("tubenoad").join("subtitles_cache");

        Self {
            http,
            mem_cache: Arc::new(RwLock::new(HashMap::new())),
            bing_session: Arc::new(RwLock::new(None)),
            cache_dir,
            active_job_id: Arc::new(AtomicU64::new(0)),
            priority_time_ms: Arc::new(AtomicU64::new(0)),
        }
    }

    pub fn update_playback_cursor(&self, sec: f64) {
        if sec.is_finite() && sec >= 0.0 {
            self.priority_time_ms
                .store((sec * 1000.0) as u64, Ordering::Relaxed);
        }
    }

    pub fn next_job_id(&self) -> u64 {
        self.active_job_id.fetch_add(1, Ordering::SeqCst) + 1
    }

    pub fn is_job_current(&self, job_id: u64) -> bool {
        self.active_job_id.load(Ordering::SeqCst) == job_id
    }

    pub async fn clear_cache(&self) {
        self.mem_cache.write().await.clear();
        if self.cache_dir.exists() {
            let _ = fs::remove_dir_all(&self.cache_dir);
        }
    }

    pub fn open_cache_dir_in_os(&self) {
        let _ = fs::create_dir_all(&self.cache_dir);
        #[cfg(target_os = "macos")]
        {
            let _ = std::process::Command::new("open")
                .arg(&self.cache_dir)
                .spawn();
        }
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let _ = std::process::Command::new("explorer")
                .arg(&self.cache_dir)
                .creation_flags(CREATE_NO_WINDOW)
                .spawn();
        }
    }

    fn cache_file_path(&self, video_id: &str) -> PathBuf {
        let safe: String = video_id
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
            .collect();
        self.cache_dir.join(format!("{}.json", safe))
    }

    async fn load_cached(&self, video_id: &str) -> Option<SubtitleUpdatePayload> {
        if let Some(hit) = self.mem_cache.read().await.get(video_id) {
            return Some(hit.clone());
        }
        let path = self.cache_file_path(video_id);
        let data = fs::read_to_string(&path).ok()?;
        let parsed: SubtitleUpdatePayload = serde_json::from_str(&data).ok()?;
        if parsed.cache_version == SUBTITLE_CACHE_VERSION
            && parsed.status == "ready"
            && !parsed.cues.is_empty()
        {
            let mut guard = self.mem_cache.write().await;
            if guard.len() >= MAX_MEM_CACHE {
                guard.clear();
            }
            guard.insert(video_id.to_string(), parsed.clone());
            return Some(parsed);
        }
        None
    }

    async fn save_cached(&self, payload: &SubtitleUpdatePayload) {
        {
            let mut guard = self.mem_cache.write().await;
            if guard.len() >= MAX_MEM_CACHE {
                guard.clear();
            }
            guard.insert(payload.video_id.clone(), payload.clone());
        }
        if fs::create_dir_all(&self.cache_dir).is_ok() {
            // Prune oldest cache files if over limit
            if let Ok(entries) = fs::read_dir(&self.cache_dir) {
                let mut files: Vec<(PathBuf, std::time::SystemTime)> = entries
                    .flatten()
                    .filter_map(|e| {
                        let p = e.path();
                        let m = e.metadata().ok()?.modified().ok()?;
                        Some((p, m))
                    })
                    .collect();
                if files.len() >= MAX_DISK_CACHE_FILES {
                    files.sort_by_key(|(_, m)| *m);
                    let to_remove = files.len().saturating_sub(MAX_DISK_CACHE_FILES - 10);
                    for (p, _) in files.into_iter().take(to_remove) {
                        let _ = fs::remove_file(p);
                    }
                }
            }
            if let Ok(json_str) = serde_json::to_string(payload) {
                let _ = fs::write(self.cache_file_path(&payload.video_id), json_str);
            }
        }
    }

    /// Run full Viewer-First subtitle extraction & progressive translation,
    /// calling `emit` for each incremental update.
    pub async fn run_job<F>(
        &self,
        video_id: String,
        start_sec: f64,
        fallback_cues: Option<Vec<RawCaptionCue>>,
        fallback_lang: Option<String>,
        emit: F,
    ) where
        F: Fn(SubtitleUpdatePayload) + Send + Sync,
    {
        let job_id = self.next_job_id();

        // 1. Instant 0ms cache hit
        if let Some(cached) = self.load_cached(&video_id).await {
            if self.is_job_current(job_id) {
                emit(cached);
            }
            return;
        }

        emit(SubtitleUpdatePayload {
            cache_version: SUBTITLE_CACHE_VERSION,
            video_id: video_id.clone(),
            status: "loading".to_string(),
            message: "Đang tải phụ đề YouTube...".to_string(),
            source_lang: String::new(),
            total_cues: 0,
            translated_count: 0,
            cues: Vec::new(),
        });

        // 2. Fetch raw cues via Tier 1 (Rust IOS InnerTube: original + YouTube native tlang=vi in parallel!)
        // or Tier 2 (WebView fallback)
        let fetched = self.fetch_captions_via_ios(&video_id).await;
        let (source_lang, raw_cues, yt_vi_cues, already_vietnamese) = match fetched {
            Some((lang, cues, vi_cues)) if !cues.is_empty() => {
                let is_vi = lang.to_lowercase().starts_with("vi");
                (lang, cues, vi_cues, is_vi)
            }
            _ => match fallback_cues {
                Some(cues) if !cues.is_empty() => {
                    let lang = fallback_lang.unwrap_or_else(|| "auto".to_string());
                    let is_vi = lang.to_lowercase().starts_with("vi");
                    (lang, cues, None, is_vi)
                }
                _ => {
                    if self.is_job_current(job_id) {
                        emit(SubtitleUpdatePayload {
                            cache_version: SUBTITLE_CACHE_VERSION,
                            video_id,
                            status: "no_captions".to_string(),
                            message: "Video này không có phụ đề CC trên YouTube (Whisper offline sẽ bổ sung ở Phase 2).".to_string(),
                            source_lang: String::new(),
                            total_cues: 0,
                            translated_count: 0,
                            cues: Vec::new(),
                        });
                    }
                    return;
                }
            },
        };

        if !self.is_job_current(job_id) {
            return;
        }

        // 3. Merge fragmented raw cues into readable sentences (<= 5.5s)
        let merged = merge_raw_cues_into_sentences(&raw_cues, MAX_SENTENCE_DURATION_SEC);
        let total = merged.len();
        if total == 0 {
            return;
        }

        // If already Vietnamese, no translation needed — return immediately & cache
        if already_vietnamese {
            let cues: Vec<TranslatedCue> = merged
                .into_iter()
                .enumerate()
                .map(|(i, c)| TranslatedCue {
                    index: i,
                    start_sec: c.start_sec,
                    end_sec: c.end_sec,
                    original: c.text.clone(),
                    translated: c.text,
                })
                .collect();
            let payload = SubtitleUpdatePayload {
                cache_version: SUBTITLE_CACHE_VERSION,
                video_id,
                status: "ready".to_string(),
                message: format!("Phụ đề tiếng Việt gốc ({total} câu)"),
                source_lang,
                total_cues: total,
                translated_count: total,
                cues,
            };
            self.save_cached(&payload).await;
            if self.is_job_current(job_id) {
                emit(payload);
            }
            return;
        }

        // Fast Path: YouTube's own native Vietnamese translation (manual vi track or &tlang=vi)
        // Translates the ENTIRE video in 1 request (~300ms) with ZERO Google Translate 429 rate limits!
        if let Some(vi_cues) = yt_vi_cues {
            if !vi_cues.is_empty() {
                let aligned = align_translated_cues_by_time(&merged, &vi_cues);
                let translated_ready = aligned.iter().filter(|c| !c.translated.is_empty()).count();
                if translated_ready > 0 {
                    let payload = SubtitleUpdatePayload {
                        cache_version: SUBTITLE_CACHE_VERSION,
                        video_id,
                        status: "ready".to_string(),
                        message: format!("Hoàn tất Vietsub ({total} câu)"),
                        source_lang,
                        total_cues: total,
                        translated_count: total,
                        cues: aligned,
                    };
                    self.save_cached(&payload).await;
                    if self.is_job_current(job_id) {
                        emit(payload);
                    }
                    return;
                }
            }
        }

        // Initialize cue slots with empty translations and emit immediately so
        // Original subtitles & Sidebar appear right away (~0.3s) while Vietsub streams in!
        let mut all_cues: Vec<TranslatedCue> = merged
            .iter()
            .enumerate()
            .map(|(i, c)| TranslatedCue {
                index: i,
                start_sec: c.start_sec,
                end_sec: c.end_sec,
                original: c.text.clone(),
                translated: String::new(),
            })
            .collect();

        self.update_playback_cursor(start_sec);

        emit(SubtitleUpdatePayload {
            cache_version: SUBTITLE_CACHE_VERSION,
            video_id: video_id.clone(),
            status: "translating".to_string(),
            message: format!("Đang dịch 0/{total} câu..."),
            source_lang: source_lang.clone(),
            total_cues: total,
            translated_count: 0,
            cues: all_cues.clone(),
        });

        let mut translated_flags = vec![false; total];
        let mut translated_count = 0usize;
        let mut succeeded_count = 0usize;
        let mut is_first_batch = true;

        // Dynamic Viewer-First loop: always pick the untranslated batch covering the user's
        // current playback cursor FIRST (survives YouTube auto-resume & user scrubbing!).
        while translated_count < total {
            if !self.is_job_current(job_id) {
                return;
            }

            let cur_sec = (self.priority_time_ms.load(Ordering::Relaxed) as f64) / 1000.0;
            let pivot = all_cues
                .iter()
                .position(|c| c.end_sec >= cur_sec)
                .unwrap_or(0);

            let batch_size = if is_first_batch {
                QUICK_FIRST_BATCH_SIZE
            } else {
                ROLLING_BATCH_SIZE
            };
            is_first_batch = false;

            // Find first untranslated cue at/near pivot -> forward -> wrap around to 0
            let start_idx = (pivot.saturating_sub(1)..total)
                .find(|&i| !translated_flags[i])
                .or_else(|| (0..pivot).find(|&i| !translated_flags[i]));

            let Some(first_untranslated) = start_idx else {
                break;
            };

            // Keep batch under ~900 chars (Bing Translator v3 limit is 1000 chars/request)
            let mut batch_indices = Vec::with_capacity(batch_size);
            let mut batch_chars = 0usize;
            for i in first_untranslated..total {
                if !translated_flags[i] {
                    let cue_len = all_cues[i].original.len() + GTX_SEP.len();
                    if !batch_indices.is_empty() && batch_chars + cue_len > 880 {
                        break;
                    }
                    batch_indices.push(i);
                    batch_chars += cue_len;
                    if batch_indices.len() >= batch_size {
                        break;
                    }
                }
            }
            if batch_indices.is_empty() {
                break;
            }

            let originals: Vec<String> = batch_indices
                .iter()
                .map(|&idx| all_cues[idx].original.clone())
                .collect();

            let translated_batch = self.translate_batch_multi(&originals, &source_lang).await;
            if !self.is_job_current(job_id) {
                return;
            }

            for (idx, tr_opt) in batch_indices.into_iter().zip(translated_batch.into_iter()) {
                if !translated_flags[idx] {
                    translated_flags[idx] = true;
                    translated_count += 1;
                }
                if let Some(tr) = tr_opt {
                    succeeded_count += 1;
                    all_cues[idx].translated = tr;
                } else {
                    all_cues[idx].translated = all_cues[idx].original.clone();
                }
            }

            let is_done = translated_count >= total;
            let payload = SubtitleUpdatePayload {
                cache_version: SUBTITLE_CACHE_VERSION,
                video_id: video_id.clone(),
                status: if is_done {
                    "ready".to_string()
                } else {
                    "translating".to_string()
                },
                message: if is_done {
                    if succeeded_count > 0 {
                        format!("Hoàn tất Vietsub ({total} câu)")
                    } else {
                        "Không thể kết nối dịch vụ dịch (đang hiển thị phụ đề gốc)".to_string()
                    }
                } else {
                    format!("Đang dịch {translated_count}/{total} câu...")
                },
                source_lang: source_lang.clone(),
                total_cues: total,
                translated_count,
                cues: all_cues.clone(),
            };

            // Only persist to disk cache if translation actually succeeded
            if is_done && succeeded_count * 2 >= total {
                self.save_cached(&payload).await;
            }
            emit(payload);
        }
    }

    async fn fetch_captions_via_ios(
        &self,
        video_id: &str,
    ) -> Option<(String, Vec<RawCaptionCue>, Option<Vec<RawCaptionCue>>)> {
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
                    "hl": "en",
                    "gl": "US"
                }
            },
            "contentCheckOk": true,
            "racyCheckOk": true
        });

        let resp = self
            .http
            .post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
            .header("Content-Type", "application/json")
            .header("X-YouTube-Client-Name", "5")
            .header("X-YouTube-Client-Version", IOS_CLIENT_VERSION)
            .json(&body)
            .send()
            .await
            .ok()?;

        if !resp.status().is_success() {
            return None;
        }
        let val: serde_json::Value = resp.json().await.ok()?;
        let tracks = extract_caption_tracks(&val);
        let original_lang = detect_original_spoken_language(&val, &tracks);
        let selected = select_best_caption_track(&tracks, &original_lang)?;

        let orig_url = ensure_json3_url(&selected.base_url);

        // Fetch YouTube's native Vietnamese translation in parallel:
        // Prefer human-written Vietnamese manual track if available; otherwise use YouTube's &tlang=vi
        // on the exact same source track (100% timestamp-aligned, 1 request, zero GTX 429 rate-limits!).
        let vi_url = if selected.lang.to_lowercase().starts_with("vi") {
            None
        } else if let Some(manual_vi) = tracks
            .iter()
            .find(|t| !t.is_asr && t.lang.to_lowercase().starts_with("vi"))
        {
            Some(ensure_json3_url(&manual_vi.base_url))
        } else {
            Some(format!("{}&tlang=vi", orig_url))
        };

        let orig_fut = self.fetch_json3_cues(&orig_url);
        let vi_fut = async {
            match &vi_url {
                Some(u) => self.fetch_json3_cues(u).await,
                None => None,
            }
        };

        let (orig_cues_opt, vi_cues_opt) = tokio::join!(orig_fut, vi_fut);
        let orig_cues = orig_cues_opt?;
        if orig_cues.is_empty() {
            return None;
        }
        Some((selected.lang.clone(), orig_cues, vi_cues_opt))
    }

    async fn fetch_json3_cues(&self, url: &str) -> Option<Vec<RawCaptionCue>> {
        let cap_resp = self.http.get(url).send().await.ok()?;
        if !cap_resp.status().is_success() {
            return None;
        }
        let json3: serde_json::Value = cap_resp.json().await.ok()?;
        let cues = parse_json3_to_raw_cues(&json3);
        if cues.is_empty() {
            None
        } else {
            Some(cues)
        }
    }

    /// Multi-provider translation batcher:
    /// 1. Microsoft Bing Translator v3 (LLM-powered, batch JSON/text, independent of Google 429)
    /// 2. Google Translate GTX (fallback)
    /// 3. MyMemory Translated API (per-sentence fallback if both Bing and Google are unavailable)
    async fn translate_batch_multi(
        &self,
        texts: &[String],
        source_lang: &str,
    ) -> Vec<Option<String>> {
        if texts.is_empty() {
            return Vec::new();
        }
        let joined = texts.join(GTX_SEP);

        // Provider 1: Bing Translator v3 (LLM-powered, fast batching)
        if let Some(translated) = self.call_bing_translate(&joined).await {
            let parts = split_gtx_batch_response(&translated);
            if parts.len() == texts.len() {
                return parts.into_iter().map(Some).collect();
            }
        }

        // Provider 2: Google Translate GTX (batch)
        if let Some(translated) = self.call_gtx_single(&joined).await {
            let parts = split_gtx_batch_response(&translated);
            if parts.len() == texts.len() {
                return parts.into_iter().map(Some).collect();
            }
        }

        // Provider 3: Per-sentence fallback (Bing -> MyMemory -> GTX, gentle pacing)
        let mut results = Vec::with_capacity(texts.len());
        for t in texts {
            let tr = match self.call_bing_translate(t).await {
                Some(v) => Some(v),
                None => match self.call_mymemory_single(t, source_lang).await {
                    Some(v) => Some(v),
                    None => self.call_gtx_single(t).await,
                },
            };
            results.push(tr);
        }
        results
    }

    async fn get_bing_session(&self, force_refresh: bool) -> Option<(String, String, String, String, u32)> {
        if !force_refresh {
            let mut guard = self.bing_session.write().await;
            if let Some(s) = guard.as_mut() {
                if s.fetched_at.elapsed().as_secs() < BING_TOKEN_TTL_SECS {
                    s.counter = s.counter.wrapping_add(1);
                    return Some((
                        s.ig.clone(),
                        s.iid.clone(),
                        s.key.clone(),
                        s.token.clone(),
                        s.counter,
                    ));
                }
            }
        }

        let html = self
            .http
            .get("https://www.bing.com/translator")
            .header("User-Agent", DESKTOP_UA)
            .send()
            .await
            .ok()?
            .text()
            .await
            .ok()?;

        let (ig, iid, key, token) = parse_bing_tokens(&html)?;
        let mut guard = self.bing_session.write().await;
        *guard = Some(BingSession {
            fetched_at: std::time::Instant::now(),
            ig: ig.clone(),
            iid: iid.clone(),
            key: key.clone(),
            token: token.clone(),
            counter: 1,
        });
        Some((ig, iid, key, token, 1))
    }

    async fn call_bing_translate(&self, text: &str) -> Option<String> {
        for attempt in 0..2 {
            let (ig, iid, key, token, counter) = self.get_bing_session(attempt == 1).await?;
            let url = format!(
                "https://www.bing.com/ttranslatev3?isVertical=1&IG={}&IID={}.{}",
                ig, iid, counter
            );
            let resp = self
                .http
                .post(&url)
                .header("User-Agent", DESKTOP_UA)
                .header("Referer", "https://www.bing.com/translator")
                .form(&[
                    ("fromLang", "auto-detect"),
                    ("to", "vi"),
                    ("text", text),
                    ("token", token.as_str()),
                    ("key", key.as_str()),
                ])
                .send()
                .await
                .ok()?;

            if resp.status().is_success() {
                if let Ok(val) = resp.json::<serde_json::Value>().await {
                    if let Some(out) = parse_bing_response(&val) {
                        return Some(out);
                    }
                }
            }
        }
        None
    }

    async fn call_mymemory_single(&self, text: &str, source_lang: &str) -> Option<String> {
        let src = source_lang
            .split('-')
            .next()
            .filter(|s| !s.is_empty() && *s != "auto" && *s != "und")
            .unwrap_or("en");
        let langpair = format!("{}|vi", src);
        let resp = self
            .http
            .get("https://api.mymemory.translated.net/get")
            .header("User-Agent", DESKTOP_UA)
            .query(&[("q", text), ("langpair", langpair.as_str())])
            .send()
            .await
            .ok()?;

        if !resp.status().is_success() {
            return None;
        }
        let val: serde_json::Value = resp.json().await.ok()?;
        let status = val.get("responseStatus").and_then(|v| v.as_u64()).unwrap_or(0);
        if status != 200 {
            return None;
        }
        let tr = val
            .get("responseData")
            .and_then(|d| d.get("translatedText"))
            .and_then(|v| v.as_str())?
            .trim()
            .to_string();
        if tr.is_empty() {
            None
        } else {
            Some(tr)
        }
    }

    async fn call_gtx_single(&self, text: &str) -> Option<String> {
        let resp = self
            .http
            .get("https://translate.googleapis.com/translate_a/single")
            .header("User-Agent", DESKTOP_UA)
            .query(&[
                ("client", "gtx"),
                ("sl", "auto"),
                ("tl", "vi"),
                ("dt", "t"),
                ("q", text),
            ])
            .send()
            .await
            .ok()?;

        if !resp.status().is_success() {
            return None;
        }
        let val: serde_json::Value = resp.json().await.ok()?;
        let sentences = val.get(0)?.as_array()?;
        let mut out = String::new();
        for seg in sentences {
            if let Some(s) = seg.get(0).and_then(|v| v.as_str()) {
                out.push_str(s);
            }
        }
        if out.trim().is_empty() {
            None
        } else {
            Some(out)
        }
    }
}

pub fn parse_bing_tokens(html: &str) -> Option<(String, String, String, String)> {
    let ig_pos = html.find("IG:\"")?;
    let ig_rest = &html[ig_pos + 4..];
    let ig_end = ig_rest.find('"')?;
    let ig = ig_rest[..ig_end].to_string();

    let iid = if let Some(iid_pos) = html.find("data-iid=\"") {
        let r = &html[iid_pos + 10..];
        r.find('"')
            .map(|e| r[..e].to_string())
            .unwrap_or_else(|| "translator.5028".to_string())
    } else {
        "translator.5028".to_string()
    };

    let p_pos = html.find("params_AbusePreventionHelper")?;
    let bracket = html[p_pos..].find('[')?;
    let arr_str = &html[p_pos + bracket + 1..];
    let comma = arr_str.find(',')?;
    let key = arr_str[..comma].trim().to_string();
    let after_comma = &arr_str[comma + 1..];
    let q1 = after_comma.find('"')?;
    let token_rest = &after_comma[q1 + 1..];
    let q2 = token_rest.find('"')?;
    let token = token_rest[..q2].to_string();

    if ig.is_empty() || key.is_empty() || token.is_empty() {
        return None;
    }
    Some((ig, iid, key, token))
}

pub fn parse_bing_response(val: &serde_json::Value) -> Option<String> {
    let text = val
        .as_array()?
        .first()?
        .get("translations")?
        .as_array()?
        .first()?
        .get("text")?
        .as_str()?
        .to_string();
    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}

fn ensure_json3_url(base_url: &str) -> String {
    if base_url.contains("fmt=") {
        base_url.to_string()
    } else if base_url.contains('?') {
        format!("{}&fmt=json3", base_url)
    } else {
        format!("{}?fmt=json3", base_url)
    }
}

/// Align Vietnamese caption cues (from YouTube's manual `vi` track or `&tlang=vi`)
/// to each merged original sentence by maximum temporal overlap.
pub fn align_translated_cues_by_time(
    orig_sentences: &[RawCaptionCue],
    vi_cues: &[RawCaptionCue],
) -> Vec<TranslatedCue> {
    let mut buckets: Vec<Vec<String>> = vec![Vec::new(); orig_sentences.len()];

    for vc in vi_cues {
        let text = clean_caption_text(&vc.text);
        if text.is_empty() {
            continue;
        }
        let mut best_idx: Option<usize> = None;
        let mut best_overlap = 0.0_f64;

        for (i, oc) in orig_sentences.iter().enumerate() {
            let overlap = vc.end_sec.min(oc.end_sec) - vc.start_sec.max(oc.start_sec);
            if overlap > best_overlap {
                best_overlap = overlap;
                best_idx = Some(i);
            }
        }

        // If no direct overlap, assign to nearest sentence within 1.5s of midpoint
        if best_idx.is_none() {
            let mid = (vc.start_sec + vc.end_sec) * 0.5;
            let mut best_dist = 1.5_f64;
            for (i, oc) in orig_sentences.iter().enumerate() {
                let oc_mid = (oc.start_sec + oc.end_sec) * 0.5;
                let dist = (mid - oc_mid).abs();
                if dist < best_dist {
                    best_dist = dist;
                    best_idx = Some(i);
                }
            }
        }

        if let Some(idx) = best_idx {
            buckets[idx].push(text);
        }
    }

    orig_sentences
        .iter()
        .enumerate()
        .map(|(i, oc)| {
            let tr = buckets[i].join(" ");
            TranslatedCue {
                index: i,
                start_sec: oc.start_sec,
                end_sec: oc.end_sec,
                original: oc.text.clone(),
                translated: if tr.is_empty() { oc.text.clone() } else { tr },
            }
        })
        .collect()
}

pub fn extract_caption_tracks(data: &serde_json::Value) -> Vec<CaptionTrackMeta> {
    let mut out = Vec::new();
    let Some(arr) = data
        .get("captions")
        .and_then(|c| c.get("playerCaptionsTracklistRenderer"))
        .and_then(|r| r.get("captionTracks"))
        .and_then(|a| a.as_array())
    else {
        return out;
    };

    for ct in arr {
        let Some(base_url) = ct.get("baseUrl").and_then(|v| v.as_str()) else {
            continue;
        };
        let lang = ct
            .get("languageCode")
            .and_then(|v| v.as_str())
            .unwrap_or("und")
            .to_string();
        let is_asr = ct
            .get("kind")
            .and_then(|v| v.as_str())
            .map(|k| k == "asr")
            .unwrap_or(false);
        out.push(CaptionTrackMeta {
            lang,
            base_url: base_url.to_string(),
            is_asr,
        });
    }
    out
}

pub fn detect_original_spoken_language(
    data: &serde_json::Value,
    tracks: &[CaptionTrackMeta],
) -> String {
    if let Some(formats) = data
        .get("streamingData")
        .and_then(|s| s.get("adaptiveFormats"))
        .and_then(|a| a.as_array())
    {
        for fmt in formats {
            if let Some(at) = fmt.get("audioTrack") {
                let is_default = at
                    .get("audioIsDefault")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                if is_default {
                    if let Some(id) = at.get("id").and_then(|v| v.as_str()) {
                        if let Some(lang) = id.split('.').next() {
                            if !lang.is_empty() {
                                return lang.to_string();
                            }
                        }
                    }
                }
            }
        }
    }

    let asr_tracks: Vec<&CaptionTrackMeta> = tracks.iter().filter(|t| t.is_asr).collect();
    if asr_tracks.len() == 1 {
        return asr_tracks[0].lang.clone();
    }
    String::new()
}

/// Select best source caption track so bilingual mode ALWAYS preserves original spoken language:
/// 1. Manual track matching original spoken language
/// 2. ASR track matching original spoken language
/// 3. Manual English track
/// 4. Any manual non-Vietnamese track
/// 5. First manual track (including Vietnamese if spoken language is Vietnamese)
/// 6. First ASR track
pub fn select_best_caption_track<'a>(
    tracks: &'a [CaptionTrackMeta],
    original_lang: &str,
) -> Option<&'a CaptionTrackMeta> {
    if tracks.is_empty() {
        return None;
    }

    let orig = original_lang.to_lowercase();
    if !orig.is_empty() {
        if let Some(t) = tracks
            .iter()
            .find(|t| !t.is_asr && t.lang.to_lowercase().starts_with(&orig))
        {
            return Some(t);
        }
        if let Some(t) = tracks
            .iter()
            .find(|t| t.is_asr && t.lang.to_lowercase().starts_with(&orig))
        {
            return Some(t);
        }
    }

    if let Some(en_manual) = tracks
        .iter()
        .find(|t| !t.is_asr && t.lang.to_lowercase().starts_with("en"))
    {
        return Some(en_manual);
    }

    if let Some(non_vi_manual) = tracks
        .iter()
        .find(|t| !t.is_asr && !t.lang.to_lowercase().starts_with("vi"))
    {
        return Some(non_vi_manual);
    }

    if let Some(any_manual) = tracks.iter().find(|t| !t.is_asr) {
        return Some(any_manual);
    }

    tracks.first()
}

pub fn clean_caption_text(input: &str) -> String {
    let cleaned = input
        .replace("&gt;&gt;", " ")
        .replace(">>>", " ")
        .replace(">>", " ")
        .replace('\n', " ");
    cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn parse_json3_to_raw_cues(json3: &serde_json::Value) -> Vec<RawCaptionCue> {
    let Some(events) = json3.get("events").and_then(|e| e.as_array()) else {
        return Vec::new();
    };

    let mut raw: Vec<(f64, f64, String)> = Vec::new();
    for ev in events {
        if ev.get("aAppend").and_then(|v| v.as_bool()).unwrap_or(false) {
            continue;
        }
        let Some(start_ms) = ev.get("tStartMs").and_then(|v| v.as_f64()) else {
            continue;
        };
        let dur_ms = ev
            .get("dDurationMs")
            .and_then(|v| v.as_f64())
            .unwrap_or(2000.0);
        let Some(segs) = ev.get("segs").and_then(|v| v.as_array()) else {
            continue;
        };

        let mut text = String::new();
        for seg in segs {
            if let Some(s) = seg.get("utf8").and_then(|v| v.as_str()) {
                text.push_str(s);
            }
        }
        let normalized = clean_caption_text(&text);
        if normalized.is_empty() {
            continue;
        }
        raw.push((start_ms / 1000.0, (start_ms + dur_ms) / 1000.0, normalized));
    }

    let mut cues = Vec::with_capacity(raw.len());
    for i in 0..raw.len() {
        let (start_sec, mut end_sec, text) = raw[i].clone();
        if let Some((next_start, _, _)) = raw.get(i + 1) {
            if *next_start > start_sec && end_sec > *next_start {
                end_sec = *next_start;
            }
        }
        if end_sec <= start_sec {
            end_sec = start_sec + 1.5;
        }
        cues.push(RawCaptionCue {
            start_sec,
            end_sec,
            text,
        });
    }
    cues
}

pub fn merge_raw_cues_into_sentences(
    raw_cues: &[RawCaptionCue],
    max_duration_sec: f64,
) -> Vec<RawCaptionCue> {
    let mut merged: Vec<RawCaptionCue> = Vec::new();
    let mut cur_start = 0.0;
    let mut cur_end = 0.0;
    let mut cur_text = String::new();

    let flush = |merged: &mut Vec<RawCaptionCue>,
                 cur_start: &mut f64,
                 cur_end: &mut f64,
                 cur_text: &mut String| {
        let trimmed = cur_text.trim();
        if !trimmed.is_empty() {
            merged.push(RawCaptionCue {
                start_sec: *cur_start,
                end_sec: *cur_end,
                text: trimmed.to_string(),
            });
        }
        cur_text.clear();
    };

    for cue in raw_cues {
        let cleaned = clean_caption_text(&cue.text);
        let piece = cleaned.as_str();
        if piece.is_empty() {
            continue;
        }
        if cur_text.is_empty() {
            cur_start = cue.start_sec;
            cur_end = cue.end_sec;
            cur_text.push_str(piece);
        } else {
            let gap = cue.start_sec - cur_end;
            let next_dur = cue.end_sec - cur_start;
            let ends_sentence = cur_text.ends_with('.')
                || cur_text.ends_with('!')
                || cur_text.ends_with('?')
                || cur_text.ends_with('。')
                || cur_text.ends_with('！')
                || cur_text.ends_with('？');

            if ends_sentence || gap > MAX_GAP_SEC || next_dur > max_duration_sec {
                flush(&mut merged, &mut cur_start, &mut cur_end, &mut cur_text);
                cur_start = cue.start_sec;
                cur_end = cue.end_sec;
                cur_text.push_str(piece);
            } else {
                cur_text.push(' ');
                cur_text.push_str(piece);
                cur_end = cue.end_sec;
            }
        }
    }
    flush(&mut merged, &mut cur_start, &mut cur_end, &mut cur_text);
    merged
}

pub fn split_gtx_batch_response(translated: &str) -> Vec<String> {
    let mut parts = Vec::new();
    let mut rest = translated;
    while let Some(pos) = rest.find("===") {
        let after = &rest[pos + 3..];
        let trimmed_after = after.trim_start();
        if let Some(after_999) = trimmed_after.strip_prefix("999") {
            let trimmed_after_999 = after_999.trim_start();
            if let Some(end_rest) = trimmed_after_999.strip_prefix("===") {
                parts.push(rest[..pos].trim().to_string());
                rest = end_rest;
                continue;
            }
        }
        // Not our separator, advance past these 3 '=' chars
        let next_pos = pos + 3;
        if let Some(last) = parts.last_mut() {
            last.push_str(&rest[..next_pos]);
        } else {
            parts.push(rest[..next_pos].to_string());
        }
        rest = &rest[next_pos..];
    }
    parts.push(rest.trim().to_string());
    parts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_json3_and_clamps_overlapping_end_times() {
        let sample = json!({
            "events": [
                { "tStartMs": 1000, "dDurationMs": 3000, "segs": [{ "utf8": ">> Hello " }, { "utf8": "world" }] },
                { "tStartMs": 2500, "dDurationMs": 1500, "segs": [{ "utf8": ">>> Second\n>> line" }] },
                { "tStartMs": 4000, "aAppend": true, "segs": [{ "utf8": "ignored" }] }
            ]
        });
        let cues = parse_json3_to_raw_cues(&sample);
        assert_eq!(cues.len(), 2);
        assert_eq!(cues[0].text, "Hello world");
        assert!((cues[0].end_sec - 2.5).abs() < 1e-6);
        assert_eq!(cues[1].text, "Second line");
    }

    #[test]
    fn merges_short_cues_into_sentences_with_limit() {
        let raw = vec![
            RawCaptionCue { start_sec: 0.0, end_sec: 1.5, text: "Hello".into() },
            RawCaptionCue { start_sec: 1.5, end_sec: 3.0, text: "everyone.".into() },
            RawCaptionCue { start_sec: 3.0, end_sec: 5.0, text: "Next sentence".into() },
        ];
        let merged = merge_raw_cues_into_sentences(&raw, 5.5);
        assert_eq!(merged.len(), 2);
        assert_eq!(merged[0].text, "Hello everyone.");
        assert_eq!(merged[1].text, "Next sentence");
    }

    #[test]
    fn selects_best_caption_track_preserving_original_language_for_bilingual() {
        let tracks = vec![
            CaptionTrackMeta { lang: "en".into(), base_url: "u1".into(), is_asr: true },
            CaptionTrackMeta { lang: "ja".into(), base_url: "u2".into(), is_asr: false },
            CaptionTrackMeta { lang: "vi".into(), base_url: "u3".into(), is_asr: false },
        ];
        // Even when a manual vi track exists, pick original spoken language (ja) so bilingual has both!
        let picked = select_best_caption_track(&tracks, "ja").unwrap();
        assert_eq!(picked.lang, "ja");

        let vi_only = vec![
            CaptionTrackMeta { lang: "vi".into(), base_url: "u3".into(), is_asr: false },
        ];
        let picked_vi = select_best_caption_track(&vi_only, "vi").unwrap();
        assert_eq!(picked_vi.lang, "vi");
    }

    #[test]
    fn splits_gtx_batch_delimiter_case_insensitively() {
        let out = split_gtx_batch_response("Xin chào\n=== 999 ===\nTạm biệt");
        assert_eq!(out, vec!["Xin chào", "Tạm biệt"]);
    }

    #[test]
    fn parses_bing_tokens_and_response() {
        let html = r#"var x = {IG:"ABCD1234"}; <div data-iid="translator.5029"></div> var params_AbusePreventionHelper = [1700000000,"tok_xyz",3600000];"#;
        let (ig, iid, key, token) = parse_bing_tokens(html).expect("must extract Bing tokens");
        assert_eq!(ig, "ABCD1234");
        assert_eq!(iid, "translator.5029");
        assert_eq!(key, "1700000000");
        assert_eq!(token, "tok_xyz");

        let resp = json!([{"translations": [{"text": "Xin chào", "to": "vi"}]}]);
        assert_eq!(parse_bing_response(&resp).as_deref(), Some("Xin chào"));
    }
}
