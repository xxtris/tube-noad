use crate::innertube::InnerTubeClient;
use crate::stt::WhisperSttEngine;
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
const SUBTITLE_CACHE_VERSION: u8 = 8;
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

fn default_target_lang_vi() -> String {
    "vi".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AvailableCaptionTrack {
    pub code: String,
    pub label: String,
    pub is_asr: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubtitleUpdatePayload {
    #[serde(default)]
    pub cache_version: u8,
    pub video_id: String,
    #[serde(default = "default_target_lang_vi")]
    pub target_lang: String,
    pub status: String, // "loading" | "translating" | "ready" | "no_captions" | "error"
    pub message: String,
    pub source_lang: String,
    #[serde(default)]
    pub available_tracks: Vec<AvailableCaptionTrack>,
    pub total_cues: usize,
    pub translated_count: usize,
    pub cues: Vec<TranslatedCue>,
}

#[derive(Debug, Clone)]
pub struct CaptionTrackMeta {
    pub lang: String,
    pub name: String,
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
    #[allow(dead_code)]
    innertube: InnerTubeClient,
    stt: WhisperSttEngine,
    mem_cache: Arc<RwLock<HashMap<String, SubtitleUpdatePayload>>>,
    stt_cues_by_video: Arc<RwLock<HashMap<String, Vec<TranslatedCue>>>>,
    bing_session: Arc<RwLock<Option<BingSession>>>,
    cache_dir: PathBuf,
    active_job_id: Arc<AtomicU64>,
    priority_time_ms: Arc<AtomicU64>,
}

impl SubtitleEngine {
    pub fn new(innertube: InnerTubeClient) -> Self {
        let http = reqwest::Client::builder()
            .user_agent(IOS_USER_AGENT)
            .timeout(Duration::from_secs(12))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
        let cache_dir = base.join("tubenoad").join("subtitles_cache");

        Self {
            http,
            innertube,
            stt: WhisperSttEngine::new(),
            mem_cache: Arc::new(RwLock::new(HashMap::new())),
            stt_cues_by_video: Arc::new(RwLock::new(HashMap::new())),
            bing_session: Arc::new(RwLock::new(None)),
            cache_dir,
            active_job_id: Arc::new(AtomicU64::new(0)),
            priority_time_ms: Arc::new(AtomicU64::new(0)),
        }
    }

    pub async fn unload_stt_now(&self) {
        self.stt.unload_now().await;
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
        self.stt_cues_by_video.write().await.clear();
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

    fn cache_key(video_id: &str, source_override: Option<&str>, target_lang: &str) -> String {
        let src = source_override
            .map(str::trim)
            .filter(|s| !s.is_empty() && *s != "auto");
        match src {
            Some(s) => format!("{}:{}:{}", video_id, s.to_ascii_lowercase(), normalize_lang(target_lang)),
            None => format!("{}:{}", video_id, normalize_lang(target_lang)),
        }
    }

    fn cache_file_path(&self, video_id: &str, source_override: Option<&str>, target_lang: &str) -> PathBuf {
        let safe_vid: String = video_id
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
            .collect();
        let safe_lang: String = normalize_lang(target_lang)
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
            .collect();
        let src = source_override
            .map(str::trim)
            .filter(|s| !s.is_empty() && *s != "auto");
        match src {
            Some(s) => {
                let safe_src: String = s
                    .chars()
                    .map(|c| if c == ':' { '_' } else { c })
                    .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
                    .collect();
                self.cache_dir
                    .join(format!("{}_{}_{}.json", safe_vid, safe_src, safe_lang))
            }
            None => self.cache_dir.join(format!("{}_{}.json", safe_vid, safe_lang)),
        }
    }

    async fn load_cached(
        &self,
        video_id: &str,
        source_override: Option<&str>,
        target_lang: &str,
    ) -> Option<SubtitleUpdatePayload> {
        let key = Self::cache_key(video_id, source_override, target_lang);
        if let Some(hit) = self.mem_cache.read().await.get(&key) {
            return Some(hit.clone());
        }
        let path = self.cache_file_path(video_id, source_override, target_lang);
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
            guard.insert(key, parsed.clone());
            return Some(parsed);
        }
        None
    }

    async fn save_cached(&self, payload: &SubtitleUpdatePayload, source_override: Option<&str>) {
        let key = Self::cache_key(&payload.video_id, source_override, &payload.target_lang);
        {
            let mut guard = self.mem_cache.write().await;
            if guard.len() >= MAX_MEM_CACHE {
                guard.clear();
            }
            guard.insert(key, payload.clone());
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
                let _ = fs::write(
                    self.cache_file_path(&payload.video_id, source_override, &payload.target_lang),
                    json_str,
                );
            }
        }
    }

    /// Run full Viewer-First subtitle extraction & progressive translation,
    /// calling `emit` for each incremental update.
    /// If `allow_stt` is true and no YouTube CC exists, falls back to Tier 3 Offline Whisper STT.
    #[allow(clippy::too_many_arguments)]
    pub async fn run_job<F>(
        &self,
        video_id: String,
        start_sec: f64,
        target_lang: String,
        source_lang_override: Option<String>,
        fallback_cues: Option<Vec<RawCaptionCue>>,
        fallback_lang: Option<String>,
        allow_stt: bool,
        emit: F,
    ) where
        F: Fn(SubtitleUpdatePayload) + Send + Sync + Clone + 'static,
    {
        let job_id = self.next_job_id();
        let target_lang = if target_lang.trim().is_empty() {
            "vi".to_string()
        } else {
            target_lang.trim().to_string()
        };
        let normalized_override: Option<String> = source_lang_override
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty() && s != "auto");

        // 1. Instant 0ms cache hit
        if let Some(cached) = self
            .load_cached(&video_id, normalized_override.as_deref(), &target_lang)
            .await
        {
            if self.is_job_current(job_id) {
                emit(cached);
            }
            return;
        }

        emit(SubtitleUpdatePayload {
            cache_version: SUBTITLE_CACHE_VERSION,
            video_id: video_id.clone(),
            target_lang: target_lang.clone(),
            status: "loading".to_string(),
            message: "Đang tải phụ đề YouTube...".to_string(),
            source_lang: String::new(),
            available_tracks: Vec::new(),
            total_cues: 0,
            translated_count: 0,
            cues: Vec::new(),
        });

        // 2. Fetch raw cues via Tier 1 (Rust IOS InnerTube: original + YouTube native tlang=<target> in parallel!)
        // or Tier 2 (WebView fallback)
        let fetched = if allow_stt && fallback_cues.is_none() {
            None
        } else {
            self.fetch_captions_via_ios(&video_id, &target_lang, normalized_override.as_deref())
                .await
        };
        let (source_lang, raw_cues, yt_translated_cues, available_tracks, already_target_lang) =
            match fetched {
                Some((lang, cues, tr_cues, avail)) if !cues.is_empty() => {
                    let is_same = same_language(&lang, &target_lang);
                    (lang, cues, tr_cues, avail, is_same)
                }
                _ => match fallback_cues {
                    Some(cues) if !cues.is_empty() => {
                        let lang = fallback_lang.unwrap_or_else(|| "auto".to_string());
                        let is_same = same_language(&lang, &target_lang);
                        (lang, cues, None, Vec::new(), is_same)
                    }
                    _ => {
                        if allow_stt {
                            // Signal WebView to stream rolling MSE audio windows from native #movie_player
                            // (unlimited duration, zero HTTP 403, zero extra bandwidth!)
                            let stt_key = Self::cache_key(&video_id, None, &target_lang);
                            let existing = self
                                .stt_cues_by_video
                                .read()
                                .await
                                .get(&stt_key)
                                .cloned()
                                .unwrap_or_default();
                            let count = existing.len();
                            if self.is_job_current(job_id) {
                                emit(SubtitleUpdatePayload {
                                    cache_version: SUBTITLE_CACHE_VERSION,
                                    video_id,
                                    target_lang,
                                    status: "stt_rolling".to_string(),
                                    message: if count > 0 {
                                        format!("Đang dịch live ({count} câu)...")
                                    } else {
                                        "Không có CC — đang dịch live toàn video...".to_string()
                                    },
                                    source_lang: "auto".to_string(),
                                    available_tracks: Vec::new(),
                                    total_cues: count,
                                    translated_count: count,
                                    cues: existing,
                                });
                            }
                            return;
                        }
                        if self.is_job_current(job_id) {
                            emit(SubtitleUpdatePayload {
                                cache_version: SUBTITLE_CACHE_VERSION,
                                video_id,
                                target_lang,
                                status: "no_captions".to_string(),
                                message: "Video không có CC, đang thử kiểm tra trình phát...".to_string(),
                                source_lang: String::new(),
                                available_tracks: Vec::new(),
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

        // If source and target language are the same, no translation needed — return immediately & cache
        if already_target_lang {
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
                target_lang,
                status: "ready".to_string(),
                message: format!("Phụ đề gốc cùng ngôn ngữ đích ({total} câu — không cần dịch)"),
                source_lang,
                available_tracks,
                total_cues: total,
                translated_count: total,
                cues,
            };
            self.save_cached(&payload, normalized_override.as_deref())
                .await;
            if self.is_job_current(job_id) {
                emit(payload);
            }
            return;
        }

        // Fast Path: YouTube's own native translation (manual target track or &tlang=<target_lang>)
        // Translates the ENTIRE video in 1 request (~300ms) with ZERO external translation cost!
        if let Some(tr_cues) = yt_translated_cues {
            if !tr_cues.is_empty() {
                let aligned = align_translated_cues_by_time(&merged, &tr_cues);
                let translated_ready = aligned.iter().filter(|c| !c.translated.is_empty()).count();
                if translated_ready > 0 {
                    let payload = SubtitleUpdatePayload {
                        cache_version: SUBTITLE_CACHE_VERSION,
                        video_id,
                        target_lang,
                        status: "ready".to_string(),
                        message: format!("Hoàn tất dịch ({total} câu)"),
                        source_lang,
                        available_tracks,
                        total_cues: total,
                        translated_count: total,
                        cues: aligned,
                    };
                    self.save_cached(&payload, normalized_override.as_deref())
                        .await;
                    if self.is_job_current(job_id) {
                        emit(payload);
                    }
                    return;
                }
            }
        }

        // Initialize cue slots with empty translations and emit immediately so
        // Original subtitles & Sidebar appear right away (~0.3s) while translations stream in!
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
            target_lang: target_lang.clone(),
            status: "translating".to_string(),
            message: format!("Đang dịch 0/{total} câu..."),
            source_lang: source_lang.clone(),
            available_tracks: available_tracks.clone(),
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

            let translated_batch = self
                .translate_batch_multi(&originals, &source_lang, &target_lang)
                .await;
            if !self.is_job_current(job_id) {
                return;
            }

            for (idx, tr_opt) in batch_indices.into_iter().zip(translated_batch) {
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
                target_lang: target_lang.clone(),
                status: if is_done {
                    "ready".to_string()
                } else {
                    "translating".to_string()
                },
                message: if is_done {
                    if succeeded_count > 0 {
                        format!("Hoàn tất dịch ({total} câu)")
                    } else {
                        "Không thể kết nối dịch vụ dịch (đang hiển thị phụ đề gốc)".to_string()
                    }
                } else {
                    format!("Đang dịch {translated_count}/{total} câu...")
                },
                source_lang: source_lang.clone(),
                available_tracks: available_tracks.clone(),
                total_cues: total,
                translated_count,
                cues: all_cues.clone(),
            };

            // Only persist to disk cache if translation actually succeeded
            if is_done && succeeded_count * 2 >= total {
                self.save_cached(&payload, normalized_override.as_deref())
                    .await;
            }
            emit(payload);
        }
    }

    /// Tier 3 Rolling MSE Whisper STT: transcribes a single ~10-20s 16 kHz mono Int16 PCM window
    /// decoded from YouTube's native #movie_player MSE buffer (WebM/Opus OR MP4/AAC, unlimited duration!).
    pub async fn process_mse_stt_window<F>(
        &self,
        video_id: String,
        window_start_sec: f64,
        target_lang: String,
        pcm_i16_bytes: Vec<u8>,
        emit: F,
    ) where
        F: Fn(SubtitleUpdatePayload) + Send + Sync + Clone + 'static,
    {
        let target_lang = if target_lang.trim().is_empty() {
            "vi".to_string()
        } else {
            target_lang.trim().to_string()
        };
        let stt_key = Self::cache_key(&video_id, None, &target_lang);

        let existing_snapshot = self
            .stt_cues_by_video
            .read()
            .await
            .get(&stt_key)
            .cloned()
            .unwrap_or_default();

        let (pcm_chunks, _) = pcm_i16_bytes.as_chunks::<2>();
        let pcm: Vec<f32> = pcm_chunks
            .iter()
            .map(|b| i16::from_le_bytes(*b) as f32 / 32768.0)
            .collect();

        if pcm.len() < 8_000 {
            emit(SubtitleUpdatePayload {
                cache_version: SUBTITLE_CACHE_VERSION,
                video_id,
                target_lang,
                status: "stt_rolling".to_string(),
                message: format!("Đang dịch live ({} câu)...", existing_snapshot.len()),
                source_lang: "auto".to_string(),
                available_tracks: Vec::new(),
                total_cues: existing_snapshot.len(),
                translated_count: existing_snapshot.len(),
                cues: existing_snapshot,
            });
            return;
        }

        let emit_prog = emit.clone();
        let vid_prog = video_id.clone();
        let tl_prog = target_lang.clone();
        let snap_prog = existing_snapshot.clone();
        let (detected_lang, raw_window_cues) = match self
            .stt
            .transcribe_pcm_window(pcm, window_start_sec, move |msg| {
                emit_prog(SubtitleUpdatePayload {
                    cache_version: SUBTITLE_CACHE_VERSION,
                    video_id: vid_prog.clone(),
                    target_lang: tl_prog.clone(),
                    status: "stt_downloading".to_string(),
                    message: msg,
                    source_lang: "auto".to_string(),
                    available_tracks: Vec::new(),
                    total_cues: snap_prog.len(),
                    translated_count: snap_prog.len(),
                    cues: snap_prog.clone(),
                });
            })
            .await
        {
            Ok(c) => c,
            Err(err_msg) => {
                emit(SubtitleUpdatePayload {
                    cache_version: SUBTITLE_CACHE_VERSION,
                    video_id,
                    target_lang,
                    status: "error".to_string(),
                    message: err_msg,
                    source_lang: "auto".to_string(),
                    available_tracks: Vec::new(),
                    total_cues: existing_snapshot.len(),
                    translated_count: existing_snapshot.len(),
                    cues: existing_snapshot,
                });
                return;
            }
        };

        let src_lang_str = detected_lang.as_deref().unwrap_or("auto");
        let skip_translation = detected_lang
            .as_deref()
            .map(|l| same_language(l, &target_lang))
            .unwrap_or(false);

        let mut new_translated: Vec<TranslatedCue> = Vec::new();
        if !raw_window_cues.is_empty() {
            if skip_translation {
                for rc in raw_window_cues {
                    new_translated.push(TranslatedCue {
                        index: 0,
                        start_sec: rc.start_sec,
                        end_sec: rc.end_sec,
                        original: rc.text.clone(),
                        translated: rc.text,
                    });
                }
            } else {
                let originals: Vec<String> =
                    raw_window_cues.iter().map(|c| c.text.clone()).collect();
                let translations = self
                    .translate_batch_multi(&originals, src_lang_str, &target_lang)
                    .await;
                for (rc, tr_opt) in raw_window_cues.into_iter().zip(translations) {
                    new_translated.push(TranslatedCue {
                        index: 0,
                        start_sec: rc.start_sec,
                        end_sec: rc.end_sec,
                        original: rc.text.clone(),
                        translated: tr_opt.unwrap_or(rc.text),
                    });
                }
            }
        }

        let merged_cues = {
            let mut guard = self.stt_cues_by_video.write().await;
            if guard.len() >= 4 && !guard.contains_key(&stt_key) {
                guard.clear();
            }
            let list = guard.entry(stt_key).or_default();
            for nc in new_translated {
                if let Some(existing) = list
                    .iter_mut()
                    .find(|old| (old.start_sec - nc.start_sec).abs() < 1.0)
                {
                    // Prefer the longer/more complete sentence from the 1.5s overlap window
                    if nc.original.len() > existing.original.len() {
                        *existing = nc;
                    }
                } else {
                    list.push(nc);
                }
            }
            list.sort_by(|a, b| {
                a.start_sec
                    .partial_cmp(&b.start_sec)
                    .unwrap_or(std::cmp::Ordering::Equal)
            });
            for (i, c) in list.iter_mut().enumerate() {
                c.index = i;
            }
            list.clone()
        };

        let count = merged_cues.len();
        let status_msg = if skip_translation {
            format!("Đang nhận dạng gốc ({count} câu — cùng ngôn ngữ đích)...")
        } else {
            format!("Đang dịch live ({count} câu) — đang nghe tiếp...")
        };
        emit(SubtitleUpdatePayload {
            cache_version: SUBTITLE_CACHE_VERSION,
            video_id,
            target_lang,
            status: "stt_rolling".to_string(),
            message: status_msg,
            source_lang: src_lang_str.to_string(),
            available_tracks: Vec::new(),
            total_cues: count,
            translated_count: count,
            cues: merged_cues,
        });
    }

    async fn fetch_captions_via_ios(
        &self,
        video_id: &str,
        target_lang: &str,
        source_lang_override: Option<&str>,
    ) -> Option<(
        String,
        Vec<RawCaptionCue>,
        Option<Vec<RawCaptionCue>>,
        Vec<AvailableCaptionTrack>,
    )> {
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
        let available_tracks: Vec<AvailableCaptionTrack> = tracks
            .iter()
            .map(|t| AvailableCaptionTrack {
                code: if t.is_asr {
                    format!("asr:{}", t.lang)
                } else {
                    t.lang.clone()
                },
                label: if t.name.is_empty() {
                    if t.is_asr {
                        format!("{} (Auto)", t.lang)
                    } else {
                        t.lang.clone()
                    }
                } else {
                    t.name.clone()
                },
                is_asr: t.is_asr,
            })
            .collect();

        let original_lang = detect_original_spoken_language(&val, &tracks);
        let selected = if let Some(ov) = source_lang_override {
            if let Some(asr_lang) = ov.strip_prefix("asr:") {
                tracks
                    .iter()
                    .find(|t| t.is_asr && t.lang.eq_ignore_ascii_case(asr_lang))
                    .or_else(|| select_best_caption_track(&tracks, &original_lang))?
            } else {
                tracks
                    .iter()
                    .find(|t| !t.is_asr && t.lang.eq_ignore_ascii_case(ov))
                    .or_else(|| tracks.iter().find(|t| t.lang.eq_ignore_ascii_case(ov)))
                    .or_else(|| select_best_caption_track(&tracks, &original_lang))?
            }
        } else {
            select_best_caption_track(&tracks, &original_lang)?
        };

        let orig_url = ensure_json3_url(&selected.base_url);

        // Fetch YouTube's native translation in parallel:
        // Skip if source & target are the same; prefer human-written target track if available;
        // otherwise use YouTube's built-in auto-translate (&tlang=<target_lang>) — 1 request, $0 cost!
        let tr_url = if same_language(&selected.lang, target_lang) {
            None
        } else if let Some(manual_target) = tracks
            .iter()
            .find(|t| !t.is_asr && same_language(&t.lang, target_lang))
        {
            Some(ensure_json3_url(&manual_target.base_url))
        } else {
            Some(format!("{}&tlang={}", orig_url, youtube_tlang_code(target_lang)))
        };

        let orig_fut = self.fetch_json3_cues(&orig_url);
        let tr_fut = async {
            match &tr_url {
                Some(u) => self.fetch_json3_cues(u).await,
                None => None,
            }
        };

        let (orig_cues_opt, tr_cues_opt) = tokio::join!(orig_fut, tr_fut);
        let orig_cues = orig_cues_opt?;
        if orig_cues.is_empty() {
            return None;
        }
        Some((selected.lang.clone(), orig_cues, tr_cues_opt, available_tracks))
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
        target_lang: &str,
    ) -> Vec<Option<String>> {
        if texts.is_empty() {
            return Vec::new();
        }
        if same_language(source_lang, target_lang) {
            return texts.iter().cloned().map(Some).collect();
        }
        let joined = texts.join(GTX_SEP);

        // Provider 1: Bing Translator v3 (LLM-powered, fast batching)
        if let Some(translated) = self.call_bing_translate(&joined, target_lang).await {
            let parts = split_gtx_batch_response(&translated);
            if parts.len() == texts.len() {
                return parts.into_iter().map(Some).collect();
            }
        }

        // Provider 2: Google Translate GTX (batch)
        if let Some(translated) = self.call_gtx_single(&joined, target_lang).await {
            let parts = split_gtx_batch_response(&translated);
            if parts.len() == texts.len() {
                return parts.into_iter().map(Some).collect();
            }
        }

        // Provider 3: Per-sentence fallback (Bing -> MyMemory -> GTX, gentle pacing)
        let mut results = Vec::with_capacity(texts.len());
        for t in texts {
            let tr = match self.call_bing_translate(t, target_lang).await {
                Some(v) => Some(v),
                None => match self.call_mymemory_single(t, source_lang, target_lang).await {
                    Some(v) => Some(v),
                    None => self.call_gtx_single(t, target_lang).await,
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

    async fn call_bing_translate(&self, text: &str, target_lang: &str) -> Option<String> {
        let to = bing_lang_code(target_lang);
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
                    ("to", to),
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

    async fn call_mymemory_single(
        &self,
        text: &str,
        source_lang: &str,
        target_lang: &str,
    ) -> Option<String> {
        let src = source_lang
            .split('-')
            .next()
            .filter(|s| !s.is_empty() && *s != "auto" && *s != "und")
            .unwrap_or("en");
        let tgt = mymemory_lang_code(target_lang);
        if same_language(src, tgt) {
            return Some(text.to_string());
        }
        let langpair = format!("{}|{}", src, tgt);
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

    async fn call_gtx_single(&self, text: &str, target_lang: &str) -> Option<String> {
        let tl = gtx_lang_code(target_lang);
        let resp = self
            .http
            .get("https://translate.googleapis.com/translate_a/single")
            .header("User-Agent", DESKTOP_UA)
            .query(&[
                ("client", "gtx"),
                ("sl", "auto"),
                ("tl", tl),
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

pub fn normalize_lang(code: &str) -> String {
    let lower = code.trim().to_ascii_lowercase().replace('_', "-");
    if lower.is_empty() || lower == "auto" || lower == "und" {
        return String::new();
    }
    if lower == "zh-cn" || lower == "zh-sg" || lower == "zh-hans" {
        return "zh-hans".to_string();
    }
    if lower == "zh-tw" || lower == "zh-hk" || lower == "zh-mo" || lower == "zh-hant" {
        return "zh-hant".to_string();
    }
    lower.split('-').next().unwrap_or(&lower).to_string()
}

pub fn same_language(source: &str, target: &str) -> bool {
    let s = normalize_lang(source);
    let t = normalize_lang(target);
    if s.is_empty() || t.is_empty() {
        return false;
    }
    if s == t {
        return true;
    }
    // Whisper returns generic "zh" for Mandarin; treat it as matching zh-hans
    if s == "zh" && t == "zh-hans" {
        return true;
    }
    false
}

pub fn youtube_tlang_code(target: &str) -> &str {
    match target.trim() {
        "zh-Hans" | "zh-CN" | "zh-hans" => "zh-Hans",
        "zh-Hant" | "zh-TW" | "zh-hant" => "zh-Hant",
        "" => "vi",
        other => other,
    }
}

pub fn bing_lang_code(target: &str) -> &str {
    match target.trim() {
        "zh-Hans" | "zh-CN" | "zh-hans" => "zh-Hans",
        "zh-Hant" | "zh-TW" | "zh-hant" => "zh-Hant",
        "" => "vi",
        other => other,
    }
}

pub fn gtx_lang_code(target: &str) -> &str {
    match target.trim() {
        "zh-Hans" | "zh-CN" | "zh-hans" => "zh-CN",
        "zh-Hant" | "zh-TW" | "zh-hant" => "zh-TW",
        "" => "vi",
        other => other,
    }
}

pub fn mymemory_lang_code(target: &str) -> &str {
    match target.trim() {
        "zh-Hans" | "zh-CN" | "zh-hans" => "zh-CN",
        "zh-Hant" | "zh-TW" | "zh-hant" => "zh-TW",
        "" => "vi",
        other => other,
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
        let name = ct
            .get("name")
            .and_then(|n| {
                n.get("simpleText").and_then(|s| s.as_str()).or_else(|| {
                    n.get("runs")
                        .and_then(|r| r.as_array())
                        .and_then(|a| a.first())
                        .and_then(|f| f.get("text"))
                        .and_then(|s| s.as_str())
                })
            })
            .unwrap_or("")
            .trim()
            .to_string();
        out.push(CaptionTrackMeta {
            lang,
            name,
            base_url: base_url.to_string(),
            is_asr,
        });
    }
    out
}

fn infer_language_from_text_script(text: &str) -> &'static str {
    let mut has_kana = false;
    let mut has_hangul = false;
    let mut has_cjk = false;
    let mut has_thai = false;
    let mut has_cyrillic = false;

    for ch in text.chars() {
        match ch {
            '\u{3040}'..='\u{30FF}' => has_kana = true,
            '\u{AC00}'..='\u{D7AF}' => has_hangul = true,
            '\u{4E00}'..='\u{9FFF}' => has_cjk = true,
            '\u{0E00}'..='\u{0E7F}' => has_thai = true,
            '\u{0400}'..='\u{04FF}' => has_cyrillic = true,
            _ => {}
        }
    }

    if has_kana {
        "ja"
    } else if has_hangul {
        "ko"
    } else if has_cjk {
        "zh"
    } else if has_thai {
        "th"
    } else if has_cyrillic {
        "ru"
    } else {
        ""
    }
}

pub fn detect_original_spoken_language(
    data: &serde_json::Value,
    tracks: &[CaptionTrackMeta],
) -> String {
    let has_manual = tracks.iter().any(|t| !t.is_asr);

    // 1. Multi-language dubbed videos explicitly mark the default audio track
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

    // 2. Single ASR track — ONLY trust it when either there are no manual tracks,
    // OR a manual track also exists in the same language (prevents misdetected music ASR
    // like Indonesian `a.id` on Japanese MVs from overriding real human-written tracks!)
    let asr_tracks: Vec<&CaptionTrackMeta> = tracks.iter().filter(|t| t.is_asr).collect();
    if asr_tracks.len() == 1 {
        let asr_lang = &asr_tracks[0].lang;
        let asr_family = lang_base_family(asr_lang);
        let manual_confirms_asr = tracks
            .iter()
            .any(|t| !t.is_asr && (same_language(&t.lang, asr_lang) || lang_base_family(&t.lang) == asr_family));
        if !has_manual || manual_confirms_asr {
            return asr_lang.clone();
        }
    }

    // 3. Infer spoken language from unmistakable non-Latin scripts in the video title (e.g., Chinese/Japanese/Korean)
    if let Some(title) = data
        .get("videoDetails")
        .and_then(|v| v.get("title"))
        .and_then(|t| t.as_str())
    {
        let script_lang = infer_language_from_text_script(title);
        if !script_lang.is_empty() {
            return script_lang.to_string();
        }
    }

    String::new()
}

fn lang_base_family(code: &str) -> String {
    let lower = code.trim().to_ascii_lowercase().replace('_', "-");
    lower.split('-').next().unwrap_or(&lower).to_string()
}

/// Select best source caption track so bilingual mode ALWAYS preserves high-quality subtitles:
/// 1. Manual track matching original spoken language (exact normalized match, then base family)
/// 2. Any other human-written manual track (NEVER let a mismatched/garbage ASR beat manual tracks!)
/// 3. ASR track matching original spoken language (only when no manual tracks exist)
/// 4. First available ASR / track
pub fn select_best_caption_track<'a>(
    tracks: &'a [CaptionTrackMeta],
    original_lang: &str,
) -> Option<&'a CaptionTrackMeta> {
    if tracks.is_empty() {
        return None;
    }

    if !original_lang.trim().is_empty() {
        let orig_family = lang_base_family(original_lang);

        // 1a. Exact normalized manual match (e.g. zh-CN -> zh-Hans, ja -> ja)
        if let Some(t) = tracks
            .iter()
            .find(|t| !t.is_asr && same_language(&t.lang, original_lang))
        {
            return Some(t);
        }
        // 1b. Same base language family manual match (e.g. zh -> zh-Hans or zh-Hant)
        if !orig_family.is_empty() {
            if let Some(t) = tracks
                .iter()
                .find(|t| !t.is_asr && lang_base_family(&t.lang) == orig_family)
            {
                return Some(t);
            }
        }
    }

    // 2. Always prefer ANY human-written manual track over a mismatched auto-generated ASR track
    if let Some(any_manual) = tracks.iter().find(|t| !t.is_asr) {
        return Some(any_manual);
    }

    // 3. Only when zero manual tracks exist, pick the best ASR track
    if !original_lang.trim().is_empty() {
        let orig_family = lang_base_family(original_lang);
        if let Some(t) = tracks
            .iter()
            .find(|t| t.is_asr && same_language(&t.lang, original_lang))
        {
            return Some(t);
        }
        if !orig_family.is_empty() {
            if let Some(t) = tracks
                .iter()
                .find(|t| t.is_asr && lang_base_family(&t.lang) == orig_family)
            {
                return Some(t);
            }
        }
    }

    if let Some(any_asr) = tracks.iter().find(|t| t.is_asr) {
        return Some(any_asr);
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
            CaptionTrackMeta { lang: "en".into(), name: "English".into(), base_url: "u1".into(), is_asr: true },
            CaptionTrackMeta { lang: "ja".into(), name: "Japanese".into(), base_url: "u2".into(), is_asr: false },
            CaptionTrackMeta { lang: "vi".into(), name: "Vietnamese".into(), base_url: "u3".into(), is_asr: false },
        ];
        // Even when a manual vi track exists, pick original spoken language (ja) so bilingual has both!
        let picked = select_best_caption_track(&tracks, "ja").unwrap();
        assert_eq!(picked.lang, "ja");

        let vi_only = vec![
            CaptionTrackMeta { lang: "vi".into(), name: "Vietnamese".into(), base_url: "u3".into(), is_asr: false },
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

    #[test]
    fn matches_same_language_and_maps_provider_codes() {
        assert!(same_language("en-US", "en"));
        assert!(same_language("vi-VN", "vi"));
        assert!(same_language("zh-CN", "zh-Hans"));
        assert!(same_language("zh", "zh-Hans"));
        assert!(!same_language("zh-TW", "zh-Hans"));
        assert!(!same_language("en", "vi"));
        assert!(!same_language("auto", "vi"));

        assert_eq!(youtube_tlang_code("zh-Hans"), "zh-Hans");
        assert_eq!(bing_lang_code("zh-Hans"), "zh-Hans");
        assert_eq!(gtx_lang_code("zh-Hans"), "zh-CN");
        assert_eq!(mymemory_lang_code("zh-Hant"), "zh-TW");
    }

    #[test]
    fn picks_chinese_source_track_over_english_for_chinese_videos() {
        let tracks = vec![
            CaptionTrackMeta { lang: "en".into(), name: "English".into(), base_url: "u_en".into(), is_asr: false },
            CaptionTrackMeta { lang: "zh-Hans".into(), name: "Chinese (Simplified)".into(), base_url: "u_zh".into(), is_asr: false },
            CaptionTrackMeta { lang: "vi".into(), name: "Vietnamese".into(), base_url: "u_vi".into(), is_asr: false },
        ];

        // Case 1: No audioTrack / no ASR, Chinese title -> infers "zh" -> picks zh-Hans (not en)
        let pr_title = json!({
            "videoDetails": { "title": "学中文日常对话 第1集" }
        });
        let detected = detect_original_spoken_language(&pr_title, &tracks);
        assert_eq!(detected, "zh");
        let picked = select_best_caption_track(&tracks, &detected).unwrap();
        assert_eq!(picked.lang, "zh-Hans");

        // Case 2: audioTrack says "zh-CN.4" while caption track is "zh-Hans" -> matches via same_language
        let pr_audio = json!({
            "streamingData": {
                "adaptiveFormats": [
                    { "audioTrack": { "audioIsDefault": true, "id": "zh-CN.4" } }
                ]
            }
        });
        let detected2 = detect_original_spoken_language(&pr_audio, &tracks);
        assert_eq!(detected2, "zh-CN");
        let picked2 = select_best_caption_track(&tracks, &detected2).unwrap();
        assert_eq!(picked2.lang, "zh-Hans");
    }

    #[test]
    fn manual_tracks_always_beat_misdetected_asr_track() {
        // Real case from SX_ViT4Ra7k (Kenshi Yonezu - Lemon): YouTube misdetected singing as Indonesian ASR (`id`)
        // while human-written zh-Hans, zh-Hant, en, ko manual tracks exist!
        let tracks = vec![
            CaptionTrackMeta { lang: "zh-Hans".into(), name: "Chinese (Simplified)".into(), base_url: "u_zh".into(), is_asr: false },
            CaptionTrackMeta { lang: "zh-Hant".into(), name: "Chinese (Traditional)".into(), base_url: "u_zht".into(), is_asr: false },
            CaptionTrackMeta { lang: "en".into(), name: "English".into(), base_url: "u_en".into(), is_asr: false },
            CaptionTrackMeta { lang: "id".into(), name: "Indonesian (auto-generated)".into(), base_url: "u_id".into(), is_asr: true },
            CaptionTrackMeta { lang: "ko".into(), name: "Korean".into(), base_url: "u_ko".into(), is_asr: false },
        ];
        let pr = json!({
            "videoDetails": { "title": "米津玄師  Kenshi Yonezu  - Lemon" }
        });
        let detected = detect_original_spoken_language(&pr, &tracks);
        assert_ne!(detected, "id");
        let picked = select_best_caption_track(&tracks, &detected).unwrap();
        assert!(!picked.is_asr);
        assert_eq!(picked.lang, "zh-Hans");
    }
}
