use crate::subtitle::{clean_caption_text, RawCaptionCue};
use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

const WHISPER_MODEL_FILENAME: &str = "ggml-tiny-q5_1.bin";
const WHISPER_MODEL_URL: &str =
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny-q5_1.bin";
const MIN_VALID_MODEL_BYTES: u64 = 20 * 1024 * 1024; // ~31 MB expected
const WHISPER_SAMPLE_RATE: usize = 16_000;
const IDLE_UNLOAD_SECS: u64 = 60;

struct LoadedWhisper {
    ctx: Arc<WhisperContext>,
    last_used: Instant,
}

#[derive(Clone)]
pub struct WhisperSttEngine {
    http: reqwest::Client,
    models_dir: PathBuf,
    loaded: Arc<Mutex<Option<LoadedWhisper>>>,
    downloading: Arc<Mutex<()>>,
}

impl WhisperSttEngine {
    pub fn new() -> Self {
        let http = reqwest::Client::builder()
            .user_agent("tubenoad/0.1.0")
            .timeout(Duration::from_secs(120))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
        let models_dir = base.join("tubenoad").join("models");

        Self {
            http,
            models_dir,
            loaded: Arc::new(Mutex::new(None)),
            downloading: Arc::new(Mutex::new(())),
        }
    }

    pub fn model_path(&self) -> PathBuf {
        self.models_dir.join(WHISPER_MODEL_FILENAME)
    }

    pub fn is_model_downloaded(&self) -> bool {
        fs::metadata(self.model_path())
            .map(|m| m.len() >= MIN_VALID_MODEL_BYTES)
            .unwrap_or(false)
    }

    /// Immediately drop the WhisperContext from RAM, releasing all Metal/CPU buffers to the OS.
    pub async fn unload_now(&self) {
        let mut guard = self.loaded.lock().await;
        if guard.is_some() {
            *guard = None;
        }
    }

    /// Schedule an idle watchdog that drops the WhisperContext after `IDLE_UNLOAD_SECS` of inactivity.
    fn schedule_idle_unload(&self) {
        let loaded = Arc::clone(&self.loaded);
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_secs(IDLE_UNLOAD_SECS + 2)).await;
            let mut guard = loaded.lock().await;
            if let Some(entry) = guard.as_ref() {
                if entry.last_used.elapsed() >= Duration::from_secs(IDLE_UNLOAD_SECS) {
                    *guard = None;
                }
            }
        });
    }

    /// Ensure the GGML model file exists on disk (downloaded once, then always loaded from disk).
    pub async fn ensure_model_downloaded<F>(&self, on_progress: F) -> Result<PathBuf, String>
    where
        F: Fn(String) + Send + Sync,
    {
        let target = self.model_path();
        if self.is_model_downloaded() {
            return Ok(target);
        }

        // Serialize concurrent downloads so the model is never downloaded twice
        let _dl_guard = self.downloading.lock().await;
        if self.is_model_downloaded() {
            return Ok(target);
        }

        fs::create_dir_all(&self.models_dir)
            .map_err(|e| format!("Không thể tạo thư mục models: {e}"))?;

        on_progress("Đang tải mô hình Whisper offline (~31 MB, chỉ tải 1 lần)...".to_string());

        let mut resp = self
            .http
            .get(WHISPER_MODEL_URL)
            .send()
            .await
            .map_err(|e| format!("Lỗi tải mô hình Whisper: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!("HTTP {} khi tải mô hình Whisper", resp.status()));
        }

        let total_bytes = resp.content_length().unwrap_or(32_200_000);
        let part_path = target.with_extension("bin.part");
        let mut file =
            File::create(&part_path).map_err(|e| format!("Không thể tạo file tạm: {e}"))?;

        let mut downloaded: u64 = 0;
        let mut last_report = Instant::now();

        while let Some(chunk) = resp
            .chunk()
            .await
            .map_err(|e| format!("Lỗi đọc luồng tải model: {e}"))?
        {
            file.write_all(&chunk)
                .map_err(|e| format!("Lỗi ghi đĩa model: {e}"))?;
            downloaded += chunk.len() as u64;

            if last_report.elapsed() >= Duration::from_millis(450) {
                last_report = Instant::now();
                let mb = downloaded as f64 / (1024.0 * 1024.0);
                let total_mb = total_bytes as f64 / (1024.0 * 1024.0);
                on_progress(format!(
                    "Đang tải Whisper offline: {:.1} / {:.1} MB...",
                    mb, total_mb
                ));
            }
        }
        drop(file);

        if downloaded < MIN_VALID_MODEL_BYTES {
            let _ = fs::remove_file(&part_path);
            return Err("File mô hình tải về không đầy đủ.".to_string());
        }

        fs::rename(&part_path, &target)
            .map_err(|e| format!("Không thể lưu file mô hình: {e}"))?;

        Ok(target)
    }

    /// Lazily load `WhisperContext` from disk (only when needed).
    async fn get_or_load_context(&self, model_path: PathBuf) -> Result<Arc<WhisperContext>, String> {
        {
            let mut guard = self.loaded.lock().await;
            if let Some(entry) = guard.as_mut() {
                entry.last_used = Instant::now();
                return Ok(Arc::clone(&entry.ctx));
            }
        }

        let ctx = tokio::task::spawn_blocking(move || {
            let mut params = WhisperContextParameters::default();
            #[cfg(target_os = "macos")]
            {
                params.use_gpu(true);
            }
            #[cfg(not(target_os = "macos"))]
            {
                params.use_gpu(false);
            }
            let path_str = model_path
                .to_str()
                .ok_or_else(|| "Đường dẫn model không hợp lệ".to_string())?;
            WhisperContext::new_with_params(path_str, params)
                .map(Arc::new)
                .map_err(|e| format!("Không thể nạp mô hình Whisper: {e}"))
        })
        .await
        .map_err(|e| format!("Lỗi thread nạp Whisper: {e}"))??;

        {
            let mut guard = self.loaded.lock().await;
            *guard = Some(LoadedWhisper {
                ctx: Arc::clone(&ctx),
                last_used: Instant::now(),
            });
        }
        self.schedule_idle_unload();
        Ok(ctx)
    }

    /// Transcribe a 16 kHz mono f32 PCM audio window, offsetting timestamps by `window_offset_sec`.
    /// Returns `(detected_language_code, cues)`.
    pub async fn transcribe_pcm_window(
        &self,
        pcm_16k: Vec<f32>,
        window_offset_sec: f64,
        on_progress: impl Fn(String) + Send + Sync,
    ) -> Result<(Option<String>, Vec<RawCaptionCue>), String> {
        if pcm_16k.len() < WHISPER_SAMPLE_RATE / 2 {
            return Ok((None, Vec::new()));
        }

        let model_path = self.ensure_model_downloaded(on_progress).await?;
        let ctx = self.get_or_load_context(model_path).await?;

        let (detected_lang, cues) = tokio::task::spawn_blocking(
            move || -> Result<(Option<String>, Vec<RawCaptionCue>), String> {
                let mut state = ctx
                    .create_state()
                    .map_err(|e| format!("Không thể khởi tạo WhisperState: {e}"))?;

                let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
                params.set_language(None); // Auto-detect spoken language
                params.set_translate(false);
                params.set_print_special(false);
                params.set_print_progress(false);
                params.set_print_realtime(false);
                params.set_print_timestamps(false);
                params.set_suppress_blank(true);
                params.set_n_threads(4);

                state
                    .full(params, &pcm_16k)
                    .map_err(|e| format!("Lỗi nhận dạng Whisper: {e}"))?;

                let lang_id = state.full_lang_id_from_state().unwrap_or(-1);
                let detected = if lang_id >= 0 {
                    whisper_rs::get_lang_str(lang_id).map(|s| s.to_string())
                } else {
                    None
                };

                let num_segs = state.full_n_segments().unwrap_or(0);
                let mut out = Vec::with_capacity(num_segs as usize);
                for i in 0..num_segs {
                    let raw_text = state.full_get_segment_text(i).unwrap_or_default();
                    let text = clean_caption_text(&raw_text);
                    if text.is_empty()
                        || text == "[BLANK_AUDIO]"
                        || text == "(music)"
                        || text == "[Music]"
                    {
                        continue;
                    }
                    let t0 = state.full_get_segment_t0(i).unwrap_or(0) as f64 / 100.0;
                    let t1 = state.full_get_segment_t1(i).unwrap_or(0) as f64 / 100.0;
                    let start_sec = window_offset_sec + t0;
                    let end_sec = (window_offset_sec + t1).max(start_sec + 1.0);
                    out.push(RawCaptionCue {
                        start_sec,
                        end_sec,
                        text,
                    });
                }
                // `state` is dropped right here, freeing per-window inference buffers immediately
                Ok((detected, out))
            },
        )
        .await
        .map_err(|e| format!("Lỗi thread Whisper: {e}"))??;

        {
            let mut guard = self.loaded.lock().await;
            if let Some(entry) = guard.as_mut() {
                entry.last_used = Instant::now();
            }
        }
        self.schedule_idle_unload();
        Ok((detected_lang, cues))
    }
}
