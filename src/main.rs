#![cfg_attr(
    all(target_os = "windows", not(debug_assertions)),
    windows_subsystem = "windows"
)]

mod blocker;
mod config;
mod innertube;
mod menu;
mod sponsorblock;
mod stt;
mod subtitle;
mod tracker;

use base64::Engine as _;
use config::{AppConfig, SubtitleSettings};
use innertube::{HybridStreamInfo, InnerTubeClient};
use muda::MenuEvent;
use serde::Deserialize;
use sponsorblock::{SponsorBlockClient, SponsorSegment};
use std::sync::{Arc, Mutex};
use subtitle::{RawCaptionCue, SubtitleEngine, SubtitleUpdatePayload};
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::window::WindowBuilder;
use tracker::{AdEventPayload, AdTracker};
use wry::WebViewBuilder;

#[cfg(target_os = "macos")]
use wry::WebViewExtMacOS;

#[cfg(target_os = "macos")]
const APP_ICON_PNG: &[u8] = include_bytes!("../assets/icon.png");

#[cfg(target_os = "windows")]
const APP_ICON_WIN_PNG: &[u8] = include_bytes!("../assets/icon_256.png");

#[cfg(target_os = "windows")]
fn load_windows_icon() -> Option<tao::window::Icon> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(APP_ICON_WIN_PNG));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::ALPHA);
    let mut reader = decoder.read_info().ok()?;
    let mut buf = vec![0; reader.output_buffer_size()];
    let info = reader.next_frame(&mut buf).ok()?;
    let rgba = buf[..info.buffer_size()].to_vec();
    tao::window::Icon::from_rgba(rgba, info.width, info.height).ok()
}

#[cfg(target_os = "macos")]
fn set_macos_dock_icon() {
    use objc2::ClassType;
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::{MainThreadMarker, NSData};

    if let Some(mtm) = MainThreadMarker::new() {
        let data = NSData::with_bytes(APP_ICON_PNG);
        if let Some(image) = NSImage::initWithData(NSImage::alloc(), &data) {
            let app = NSApplication::sharedApplication(mtm);
            unsafe {
                app.setApplicationIconImage(Some(&image));
            }
        }
    }
}

const YOUTUBE_URL: &str = "https://www.youtube.com";

// macOS WKWebView omits "Version/18.0 Safari/605.1.15" by default, which breaks Google Sign-In.
// On Windows, WebView2 already sends a genuine, always-up-to-date Evergreen Edge User-Agent
// that matches its Sec-CH-UA Client Hints & BotGuard — overriding it with a hardcoded Chrome
// version triggers YouTube's "Something went wrong. Refresh or try again later." error.
#[cfg(target_os = "macos")]
const MACOS_USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

#[derive(Debug)]
enum UserEvent {
    Menu(MenuEvent),
    Navigate(String),
    PipState(bool),
    RestoreWindow,
    SponsorSegments {
        video_id: String,
        segments: Vec<SponsorSegment>,
    },
    HybridStream {
        video_id: String,
        stream: Option<HybridStreamInfo>,
    },
    HybridChunk {
        req_id: u64,
        data_b64: Option<String>,
    },
    SubtitleUpdate(SubtitleUpdatePayload),
    SyncSubtitleMenus(SubtitleSettings),
    ExportDone { ok: bool, message: String },
    ExitTest,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type")]
enum IpcMessage {
    #[serde(rename = "sponsorblock_fetch")]
    SponsorBlockFetch { video_id: String },
    #[serde(rename = "hybrid_fetch")]
    HybridFetch { video_id: String },
    #[serde(rename = "hybrid_chunk")]
    HybridChunk {
        req_id: u64,
        stream_id: String,
        start: u64,
        end: u64,
    },
    #[serde(rename = "ad_event")]
    AdEvent {
        #[serde(flatten)]
        payload: AdEventPayload,
    },
    #[serde(rename = "open_external")]
    OpenExternal { url: String },
    #[serde(rename = "pip_state")]
    PipState { active: bool },
    #[serde(rename = "restore_window")]
    RestoreWindow,
    #[serde(rename = "subtitle_fetch")]
    SubtitleFetch {
        video_id: String,
        #[serde(default)]
        start_sec: f64,
        #[serde(default)]
        target_lang: Option<String>,
        #[serde(default)]
        source_lang_override: Option<String>,
        #[serde(default)]
        fallback_cues: Option<Vec<RawCaptionCue>>,
        #[serde(default)]
        fallback_lang: Option<String>,
        #[serde(default)]
        allow_stt: bool,
    },
    #[serde(rename = "subtitle_update_settings")]
    SubtitleUpdateSettings { settings: SubtitleSettings },
    #[serde(rename = "subtitle_cursor")]
    SubtitleCursor { sec: f64 },
    #[serde(rename = "subtitle_stt_window")]
    SubtitleSttWindow {
        video_id: String,
        window_start_sec: f64,
        #[serde(default)]
        target_lang: Option<String>,
        pcm_i16_b64: String,
    },
    #[serde(rename = "subtitle_export")]
    SubtitleExport { filename: String, content: String },
    #[serde(rename = "debug_log")]
    DebugLog { message: String },
}

fn build_init_config_script(cfg: &AppConfig, boot_id: u128) -> String {
    let sub_json = serde_json::to_string(&cfg.subtitle).unwrap_or_else(|_| "{}".to_string());
    format!(
        "window.__YT_MAC_BOOT_ID__ = {boot_id}; window.__YT_MAC_CONFIG__ = {{ adblockEnabled: {}, sponsorblockEnabled: {}, hideShorts: {}, adTrackingEnabled: {}, hybridPlayerEnabled: {}, subtitle: {sub_json} }};",
        cfg.adblock_enabled,
        cfg.sponsorblock_enabled,
        cfg.hide_shorts,
        cfg.ad_tracking_enabled,
        cfg.hybrid_player_enabled
    )
}

fn open_url_in_system_browser(url: &str) {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return;
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open").arg(url).spawn();
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }
}

fn main() -> wry::Result<()> {
    let args: Vec<String> = std::env::args().collect();
    let test_url = args
        .iter()
        .position(|a| a == "--test-url")
        .and_then(|i| args.get(i + 1))
        .cloned();
    let test_spa = args.iter().any(|a| a == "--test-spa");
    let test_login = args.iter().any(|a| a == "--test-login");
    let initial_url = test_url.clone().unwrap_or_else(|| YOUTUBE_URL.to_string());

    let runtime = tokio::runtime::Runtime::new().expect("Failed to initialize Tokio runtime");
    let sb_client = SponsorBlockClient::new();
    let innertube_client = InnerTubeClient::new();
    let subtitle_engine = SubtitleEngine::new(innertube_client.clone());
    let ad_tracker = AdTracker::new();
    let app_config = Arc::new(Mutex::new(AppConfig::load()));

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    if test_url.is_some() {
        let exit_proxy = proxy.clone();
        let secs = if test_spa { 18 } else { 14 };
        runtime.spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(secs)).await;
            let _ = exit_proxy.send_event(UserEvent::ExitTest);
        });
    }

    // Forward native macOS menu events into the tao event loop
    let menu_proxy = proxy.clone();
    MenuEvent::set_event_handler(Some(move |event| {
        let _ = menu_proxy.send_event(UserEvent::Menu(event));
    }));

    let menus = {
        let cfg = app_config.lock().unwrap();
        menu::build_menu_bar(&cfg)
    };

    #[cfg(target_os = "macos")]
    {
        menus.menu.init_for_nsapp();
        set_macos_dock_icon();
    }

    #[allow(unused_mut)]
    let mut window_builder = WindowBuilder::new()
        .with_title("TubeNoad")
        .with_inner_size(LogicalSize::new(1280.0, 820.0));

    #[cfg(target_os = "windows")]
    {
        use tao::platform::windows::WindowBuilderExtWindows;
        if let Some(icon) = load_windows_icon() {
            window_builder = window_builder
                .with_window_icon(Some(icon.clone()))
                .with_taskbar_icon(Some(icon));
        }
    }

    let window = window_builder
        .build(&event_loop)
        .expect("Failed to create window");

    #[cfg(target_os = "windows")]
    {
        use tao::platform::windows::WindowExtWindows;
        unsafe {
            let _ = menus.menu.init_for_hwnd(window.hwnd() as isize);
        }
    }

    let test_probe_script = if test_url.is_some() {
        let spa_click_js = if test_login {
            r#"
            if (window === window.top) {
              setTimeout(() => {
                log('TOP_PAGE url=' + location.href + ' title=' + JSON.stringify(document.title) + ' text=' + JSON.stringify((document.body ? document.body.innerText : '').slice(0, 220)));
                if (location.hostname === 'www.youtube.com') {
                  const btn = document.querySelector('a[href*="ServiceLogin"], ytd-masthead a[href*="accounts.google.com"]');
                  log('SIGNIN_BTN found=' + Boolean(btn) + ' href=' + (btn ? btn.href : 'none'));
                  if (btn) btn.click();
                }
              }, 2500);
              setTimeout(() => {
                log('AFTER_CLICK url=' + location.href + ' title=' + JSON.stringify(document.title) + ' text=' + JSON.stringify((document.body ? document.body.innerText : '').slice(0, 220)));
              }, 7500);
            }
            "#
        } else if test_spa {
            r#"
            let clickedResult = false;
            const clickTimer = setInterval(() => {
              if (clickedResult) return;
              const links = Array.from(document.querySelectorAll('ytd-video-renderer a#video-title'));
              const link = links.find((a) => (a.textContent || '').toUpperCase().includes('BINZ')) || links[0];
              if (link) {
                clickedResult = true;
                clearInterval(clickTimer);
                t0 = performance.now();
                log('SPA_CLICK_RESULT title=' + (link.textContent || '').trim() + ' href=' + link.getAttribute('href'));
                link.click();
              }
            }, 300);
            "#
        } else {
            ""
        };
        format!(
            r#"
        (function() {{
          if (window !== window.top) return;
          let t0 = performance.now();
          let loggedPlay = false;
          let loggedInterrupt = false;
          let loggedAd = false;
          function log(msg) {{
            if (window.ipc) window.ipc.postMessage(JSON.stringify({{ type: 'debug_log', message: `[+${{Math.round(performance.now() - t0)}}ms] ${{msg}}` }}));
          }}
          {spa_click_js}
          setInterval(() => {{
            const hv = document.getElementById('__yt_mac_hybrid_video__');
            const v = hv || document.querySelector('video.html5-main-video');
            const p = document.querySelector('#movie_player');
            const bodyText = document.body ? document.body.innerText : '';
            const sb = document.querySelector('snackbar-view-model, .snackbarViewModelHost, .snackbarViewModelEngagementBarWrapper, tp-yt-paper-toast[opened], yt-notification-action-renderer');
            if (!loggedInterrupt && sb && (sb.innerText || '').trim().length > 0) {{
              loggedInterrupt = true;
              log('SNACKBAR_SEEN tag=' + sb.tagName + ' class=' + sb.className + ' text=' + JSON.stringify((sb.innerText || '').trim()) + ' html=' + sb.outerHTML.slice(0, 350));
            }}
            if (!loggedInterrupt && (bodyText.includes('Experiencing interruptions') || bodyText.includes('gián đoạn'))) {{
              loggedInterrupt = true;
              const match = Array.from(document.querySelectorAll('*')).find((e) => e.children.length === 0 && (e.innerText || '').includes('gián đoạn'));
              const parent = match ? match.parentElement : null;
              log('INTERRUPTION_TEXT_SEEN node=' + (match ? match.tagName + '.' + match.className : 'none') + ' parent=' + (parent ? parent.tagName + '.' + parent.className : 'none') + ' text=' + JSON.stringify(match ? match.innerText : ''));
            }}
            if (!loggedAd && !hv && p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting'))) {{
              loggedAd = true;
              log('AD_SHOWING classes=' + p.className);
            }}
            if (!loggedPlay && location.pathname === '/watch' && v && v.currentTime > 0.5 && (hv || !(p && p.classList.contains('ad-showing')))) {{
              loggedPlay = true;
              const ha = document.getElementById('__yt_mac_hybrid_audio__');
              log('VIDEO_PLAYING mode=' + (hv ? 'HYBRID' : 'NATIVE') + ' currentTime=' + v.currentTime.toFixed(2) + ' duration=' + (v.duration || 0).toFixed(1) + ' muted=' + (ha ? ha.muted : v.muted));
            }}
          }}, 150);
          window.addEventListener('error', (e) => log('JS_ERR ' + e.message + ' @ ' + e.lineno));
          setTimeout(() => {{
            const v = document.querySelector('video.html5-main-video');
            const p = document.querySelector('#movie_player');
            const errEl = document.querySelector('.ytp-error, .ytp-error-content-wrap-reason, ytd-playability-error-supported-renderers');
            const chatFrame = document.querySelector('ytd-live-chat-frame');
            const chatIframe = document.querySelector('iframe#chatframe, ytd-live-chat-frame iframe');
            let iframeInfo = 'none';
            if (chatIframe) {{
              const r = chatIframe.getBoundingClientRect();
              let innerLen = -1;
              let innerHref = 'cross-origin';
              try {{
                innerHref = chatIframe.contentWindow ? chatIframe.contentWindow.location.href : 'no-cw';
                innerLen = chatIframe.contentDocument && chatIframe.contentDocument.body ? chatIframe.contentDocument.body.innerText.length : -2;
              }} catch (e) {{ innerHref = 'err:' + e.message; }}
              iframeInfo = `src=${{(chatIframe.src || '').slice(0, 80)}} w=${{Math.round(r.width)}} h=${{Math.round(r.height)}} innerHref=${{innerHref.slice(0, 80)}} innerLen=${{innerLen}}`;
            }}
            log('DOM_4S url=' + location.href + ' chatHost=' + (chatFrame ? 'yes collapsed=' + chatFrame.hasAttribute('collapsed') + ' hidden=' + chatFrame.hidden : 'no') + ' chatIframe=' + iframeInfo + ' vReady=' + (v ? v.readyState : -1) + ' pState=' + (p && p.getPlayerState ? p.getPlayerState() : 'none') + ' errTxt=' + JSON.stringify(errEl ? errEl.innerText.trim().slice(0, 120) : ''));
          }}, 4000);
          setTimeout(() => {{
            const hv = document.getElementById('__yt_mac_hybrid_video__');
            const v = hv || document.querySelector('video.html5-main-video');
            const p = document.querySelector('#movie_player');
            const errEl = document.querySelector('.ytp-error, .ytp-error-content-wrap-reason, ytd-playability-error-supported-renderers');
            const chatIframe = document.querySelector('iframe#chatframe, ytd-live-chat-frame iframe');
            let chatLen = -1;
            let chatHref = 'none';
            if (chatIframe) {{
              try {{
                chatHref = chatIframe.contentWindow ? chatIframe.contentWindow.location.href.slice(0, 50) : 'no-cw';
                chatLen = chatIframe.contentDocument && chatIframe.contentDocument.body ? chatIframe.contentDocument.body.innerText.length : -2;
              }} catch (e) {{ chatHref = 'err'; }}
            }}
            const loopBtn = document.getElementById('__yt_mac_loop_btn__');
            const pipBtn = document.getElementById('__yt_mac_pip_btn__');
            const vsBtn = document.getElementById('__yt_mac_vietsub_btn__');
            const rc = document.querySelector('#movie_player .ytp-right-controls');
            const lr = loopBtn ? loopBtn.getBoundingClientRect() : null;
            const pr = pipBtn ? pipBtn.getBoundingClientRect() : null;
            const vr = vsBtn ? vsBtn.getBoundingClientRect() : null;
            const mseDbg = window.__YT_MAC_MSE_DEBUG__ ? JSON.stringify(window.__YT_MAC_MSE_DEBUG__()) : 'none';
            const stEl = document.getElementById('__yt_mac_vietsub_status__');
            const sbItems = document.querySelectorAll('.__yt_mac_sb_item__').length;
            log('FINAL_STATE mode=' + (hv ? 'HYBRID' : 'NATIVE') + ' url=' + location.pathname + ' playing=' + loggedPlay + ' t=' + (v ? v.currentTime.toFixed(2) : 'none') + ' mse=' + mseDbg + ' sbItems=' + sbItems + ' st=' + JSON.stringify(stEl ? stEl.textContent : 'none'));
          }}, {final_ms});
        }})();
        "#,
            spa_click_js = spa_click_js,
            final_ms = if test_spa { 15500 } else { 10500 }
        )
    } else {
        String::new()
    };

    let boot_id = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(1);

    let init_script = {
        let cfg = app_config.lock().unwrap();
        format!(
            "{}\n{}\n{}\n{}\n{}\n{}",
            build_init_config_script(&cfg, boot_id),
            blocker::ADBLOCK_SCRIPT,
            blocker::SPONSORBLOCK_SCRIPT,
            blocker::HYBRID_PLAYER_SCRIPT,
            blocker::VIETSUB_SCRIPT,
            test_probe_script
        )
    };

    let ipc_proxy = proxy.clone();
    let nav_proxy = proxy.clone();
    let ipc_rt = runtime.handle().clone();
    let ipc_sb = sb_client.clone();
    let ipc_it = innertube_client.clone();
    let ipc_sub = subtitle_engine.clone();
    let ipc_tracker = ad_tracker.clone();
    let ipc_cfg = Arc::clone(&app_config);

    #[cfg(target_os = "windows")]
    let mut web_context = {
        let data_dir = dirs::config_dir()
            .unwrap_or_else(|| std::path::PathBuf::from("."))
            .join("tubenoad")
            .join("webview2");
        let _ = std::fs::create_dir_all(&data_dir);
        wry::WebContext::new(Some(data_dir))
    };

    #[cfg(target_os = "windows")]
    let webview_builder = WebViewBuilder::with_web_context(&mut web_context);

    #[cfg(not(target_os = "windows"))]
    let webview_builder = WebViewBuilder::new();

    #[cfg(target_os = "macos")]
    let webview_builder = webview_builder.with_user_agent(MACOS_USER_AGENT);

    let webview = webview_builder
        .with_url(&initial_url)
        .with_initialization_script(&init_script)
        .with_autoplay(true)
        .with_devtools(cfg!(debug_assertions))
        .with_new_window_req_handler(move |url| {
            // Note: on macOS (wry WKWebView), new_window_req_handler is invoked for ALL non-main-frame
            // navigations (including <iframe> loads like live_chat, auth frames, and ad/sodar frames).
            // Returning true allows internal iframes to load without hijacking the main window or
            // spawning the system browser for background iframes (e.g. tpc.googlesyndication.com/sodar/*).
            if url.starts_with("about:")
                || url.starts_with("https://www.youtube.com/live_chat")
                || url.starts_with("https://www.youtube.com/embed/")
                || url.contains("accounts.youtube.com")
                || url.contains("accounts.google.com")
            {
                return true;
            }
            let is_youtube_app = url.starts_with("https://music.youtube.com")
                || url.starts_with("https://www.youtubekids.com")
                || url.starts_with("https://youtubekids.com")
                || url.starts_with("https://studio.youtube.com")
                || url.starts_with("https://www.youtube.com")
                || url.starts_with("https://m.youtube.com")
                || url.starts_with("https://youtu.be");
            if is_youtube_app {
                let _ = nav_proxy.send_event(UserEvent::Navigate(url));
                return false;
            }
            // On macOS, never spawn the system browser from new_window_req_handler because third-party
            // ad/telemetry iframes (like tpc.googlesyndication.com/sodar/*) trigger this callback;
            // user-clicked external links are handled explicitly via the `open_external` IPC event.
            #[cfg(target_os = "macos")]
            {
                true
            }
            #[cfg(not(target_os = "macos"))]
            {
                open_url_in_system_browser(&url);
                false
            }
        })
        .with_ipc_handler(move |req| {
            let body = req.body();
            match serde_json::from_str::<IpcMessage>(body) {
                Ok(IpcMessage::SponsorBlockFetch { video_id }) => {
                    let (enabled, categories) = {
                        let cfg = ipc_cfg.lock().unwrap();
                        (cfg.sponsorblock_enabled, cfg.sponsorblock_categories.clone())
                    };
                    if !enabled {
                        return;
                    }
                    let client = ipc_sb.clone();
                    let ev_proxy = ipc_proxy.clone();
                    ipc_rt.spawn(async move {
                        let segments = client.fetch_segments(&video_id, &categories).await;
                        let _ = ev_proxy.send_event(UserEvent::SponsorSegments { video_id, segments });
                    });
                }
                Ok(IpcMessage::HybridFetch { video_id }) => {
                    let enabled = {
                        let cfg = ipc_cfg.lock().unwrap();
                        cfg.adblock_enabled && cfg.hybrid_player_enabled
                    };
                    let ev_proxy = ipc_proxy.clone();
                    if !enabled {
                        let _ = ev_proxy.send_event(UserEvent::HybridStream {
                            video_id,
                            stream: None,
                        });
                        return;
                    }
                    let client = ipc_it.clone();
                    ipc_rt.spawn(async move {
                        let stream = client.fetch_stream(&video_id).await;
                        let _ = ev_proxy.send_event(UserEvent::HybridStream { video_id, stream });
                    });
                }
                Ok(IpcMessage::HybridChunk {
                    req_id,
                    stream_id,
                    start,
                    end,
                }) => {
                    let client = ipc_it.clone();
                    let ev_proxy = ipc_proxy.clone();
                    ipc_rt.spawn(async move {
                        let range = format!("bytes={}-{}", start, end);
                        let data_b64 = client
                            .fetch_proxied_range(&stream_id, Some(&range))
                            .await
                            .filter(|seg| seg.status == 200 || seg.status == 206)
                            .map(|seg| base64::engine::general_purpose::STANDARD.encode(&seg.body));
                        let _ = ev_proxy.send_event(UserEvent::HybridChunk { req_id, data_b64 });
                    });
                }
                Ok(IpcMessage::AdEvent { payload }) => {
                    let tracking_enabled = ipc_cfg.lock().unwrap().ad_tracking_enabled;
                    if tracking_enabled {
                        if let Err(e) = ipc_tracker.record(payload) {
                            eprintln!("[tracker] Failed to record ad event: {e}");
                        }
                    }
                }
                Ok(IpcMessage::OpenExternal { url }) => {
                    open_url_in_system_browser(&url);
                }
                Ok(IpcMessage::PipState { active }) => {
                    let _ = ipc_proxy.send_event(UserEvent::PipState(active));
                }
                Ok(IpcMessage::RestoreWindow) => {
                    let _ = ipc_proxy.send_event(UserEvent::RestoreWindow);
                }
                Ok(IpcMessage::SubtitleFetch {
                    video_id,
                    start_sec,
                    target_lang,
                    source_lang_override,
                    fallback_cues,
                    fallback_lang,
                    allow_stt,
                }) => {
                    let resolved_target = target_lang
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or_else(|| ipc_cfg.lock().unwrap().subtitle.target_lang.clone());
                    let engine = ipc_sub.clone();
                    let ev_proxy = ipc_proxy.clone();
                    ipc_rt.spawn(async move {
                        engine
                            .run_job(
                                video_id,
                                start_sec,
                                resolved_target,
                                source_lang_override,
                                fallback_cues,
                                fallback_lang,
                                allow_stt,
                                move |update| {
                                    let _ = ev_proxy.send_event(UserEvent::SubtitleUpdate(update));
                                },
                            )
                            .await;
                    });
                }
                Ok(IpcMessage::SubtitleUpdateSettings { settings }) => {
                    let all_off = !settings.enabled && !settings.bilingual && !settings.sidebar_open;
                    {
                        let mut cfg = ipc_cfg.lock().unwrap();
                        cfg.subtitle = settings.clone();
                        let _ = cfg.save();
                    }
                    if all_off {
                        let engine = ipc_sub.clone();
                        ipc_rt.spawn(async move {
                            engine.unload_stt_now().await;
                        });
                    }
                    let _ = ipc_proxy.send_event(UserEvent::SyncSubtitleMenus(settings));
                }
                Ok(IpcMessage::SubtitleCursor { sec }) => {
                    ipc_sub.update_playback_cursor(sec);
                }
                Ok(IpcMessage::SubtitleSttWindow {
                    video_id,
                    window_start_sec,
                    target_lang,
                    pcm_i16_b64,
                }) => {
                    if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(&pcm_i16_b64) {
                        let resolved_target = target_lang
                            .filter(|s| !s.trim().is_empty())
                            .unwrap_or_else(|| ipc_cfg.lock().unwrap().subtitle.target_lang.clone());
                        let engine = ipc_sub.clone();
                        let ev_proxy = ipc_proxy.clone();
                        ipc_rt.spawn(async move {
                            engine
                                .process_mse_stt_window(
                                    video_id,
                                    window_start_sec,
                                    resolved_target,
                                    bytes,
                                    move |update| {
                                        let _ = ev_proxy.send_event(UserEvent::SubtitleUpdate(update));
                                    },
                                )
                                .await;
                        });
                    }
                }
                Ok(IpcMessage::SubtitleExport { filename, content }) => {
                    let safe_name: String = filename
                        .chars()
                        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_' || *c == '.')
                        .collect::<String>()
                        .trim_start_matches('.')
                        .replace("..", ".");
                    let final_name = if safe_name.is_empty() || safe_name == "." {
                        "tubenoad_subtitles.srt".to_string()
                    } else {
                        safe_name
                    };
                    let dir = dirs::download_dir()
                        .or_else(dirs::desktop_dir)
                        .unwrap_or_else(|| std::path::PathBuf::from("."));
                    let target = dir.join(&final_name);
                    let ev_proxy = ipc_proxy.clone();
                    match std::fs::write(&target, content) {
                        Ok(_) => {
                            let _ = ev_proxy.send_event(UserEvent::ExportDone {
                                ok: true,
                                message: format!("Đã lưu: {}", target.display()),
                            });
                        }
                        Err(e) => {
                            let _ = ev_proxy.send_event(UserEvent::ExportDone {
                                ok: false,
                                message: format!("Lỗi xuất file: {e}"),
                            });
                        }
                    }
                }
                Ok(IpcMessage::DebugLog { message }) => {
                    println!("{}", message);
                }
                Err(_) => {}
            }
        })
        .build(&window)?;

    #[cfg(target_os = "macos")]
    {
        let adblock_enabled = app_config.lock().unwrap().adblock_enabled;
        let wk = webview.webview();
        blocker::attach_macos_webkit_features(&wk, adblock_enabled);
    }

    let mut in_pip = false;

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;

        let restore_window = |win: &tao::window::Window| {
            if win.is_minimized() {
                win.set_minimized(false);
            }
            win.set_focus();
            #[cfg(target_os = "macos")]
            {
                use objc2_app_kit::NSApplication;
                use objc2_foundation::MainThreadMarker;
                if let Some(mtm) = MainThreadMarker::new() {
                    let app = NSApplication::sharedApplication(mtm);
                    #[allow(deprecated)]
                    app.activateIgnoringOtherApps(true);
                }
            }
        };

        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            }
            | Event::UserEvent(UserEvent::ExitTest) => {
                *control_flow = ControlFlow::Exit;
            }
            Event::Reopen { .. } => {
                restore_window(&window);
            }
            Event::Resumed => {
                if in_pip && window.is_minimized() {
                    restore_window(&window);
                }
            }
            Event::UserEvent(UserEvent::PipState(active)) => {
                in_pip = active;
            }
            Event::UserEvent(UserEvent::Navigate(url)) => {
                let _ = webview.load_url(&url);
            }
            Event::UserEvent(UserEvent::RestoreWindow) => {
                in_pip = false;
                restore_window(&window);
            }
            Event::UserEvent(UserEvent::SponsorSegments { video_id, segments }) => {
                if let (Ok(vid_json), Ok(seg_json)) = (
                    serde_json::to_string(&video_id),
                    serde_json::to_string(&segments),
                ) {
                    let js = format!(
                        "if (window.__YT_MAC_SET_SEGMENTS__) {{ window.__YT_MAC_SET_SEGMENTS__({}, {}); }}",
                        vid_json, seg_json
                    );
                    let _ = webview.evaluate_script(&js);
                }
            }
            Event::UserEvent(UserEvent::HybridStream { video_id, stream }) => {
                if let (Ok(vid_json), Ok(stream_json)) = (
                    serde_json::to_string(&video_id),
                    serde_json::to_string(&stream),
                ) {
                    let js = format!(
                        "if (window.__YT_MAC_HYBRID_READY__) {{ window.__YT_MAC_HYBRID_READY__({}, {}); }}",
                        vid_json, stream_json
                    );
                    let _ = webview.evaluate_script(&js);
                }
            }
            Event::UserEvent(UserEvent::HybridChunk { req_id, data_b64 }) => {
                let js = match data_b64 {
                    Some(b64) => format!(
                        "if (window.__YT_MAC_HYBRID_CHUNK__) {{ window.__YT_MAC_HYBRID_CHUNK__({}, \"{}\"); }}",
                        req_id, b64
                    ),
                    None => format!(
                        "if (window.__YT_MAC_HYBRID_CHUNK__) {{ window.__YT_MAC_HYBRID_CHUNK__({}, null); }}",
                        req_id
                    ),
                };
                let _ = webview.evaluate_script(&js);
            }
            Event::UserEvent(UserEvent::SubtitleUpdate(payload)) => {
                if let Ok(json_str) = serde_json::to_string(&payload) {
                    let js = format!(
                        "if (window.__YT_MAC_SUBTITLE_UPDATE__) {{ window.__YT_MAC_SUBTITLE_UPDATE__({}); }}",
                        json_str
                    );
                    let _ = webview.evaluate_script(&js);
                }
            }
            Event::UserEvent(UserEvent::SyncSubtitleMenus(sub)) => {
                menus.toggle_vietsub.set_checked(sub.enabled);
                menus.toggle_orig_sub.set_checked(sub.bilingual);
                menus.toggle_sub_sidebar.set_checked(sub.sidebar_open);
            }
            Event::UserEvent(UserEvent::ExportDone { ok, message }) => {
                if let Ok(msg_json) = serde_json::to_string(&message) {
                    let js = format!(
                        "if (window.__YT_MAC_SUBTITLE_EXPORT_DONE__) {{ window.__YT_MAC_SUBTITLE_EXPORT_DONE__({}, {}); }}",
                        ok, msg_json
                    );
                    let _ = webview.evaluate_script(&js);
                }
            }
            Event::UserEvent(UserEvent::Menu(menu_event)) => {
                let id = menu_event.id();
                if id == menus.go_home.id() {
                    let _ = webview.load_url(YOUTUBE_URL);
                } else if id == menus.go_back.id() {
                    let _ = webview.evaluate_script("window.history.back();");
                } else if id == menus.go_forward.id() {
                    let _ = webview.evaluate_script("window.history.forward();");
                } else if id == menus.reload.id() {
                    let _ = webview.evaluate_script("window.location.reload();");
                } else if id == menus.toggle_adblock.id() {
                    let enabled = menus.toggle_adblock.is_checked();
                    {
                        let mut cfg = app_config.lock().unwrap();
                        cfg.adblock_enabled = enabled;
                        let _ = cfg.save();
                    }
                    #[cfg(target_os = "macos")]
                    {
                        let wk = webview.webview();
                        blocker::attach_macos_webkit_features(&wk, enabled);
                    }
                    let _ = webview.evaluate_script(&format!(
                        "window.__YT_MAC_UPDATE_CONFIG__ && window.__YT_MAC_UPDATE_CONFIG__({{ adblockEnabled: {} }});",
                        enabled
                    ));
                } else if id == menus.toggle_sponsorblock.id() {
                    let enabled = menus.toggle_sponsorblock.is_checked();
                    {
                        let mut cfg = app_config.lock().unwrap();
                        cfg.sponsorblock_enabled = enabled;
                        let _ = cfg.save();
                    }
                    let _ = webview.evaluate_script(&format!(
                        "window.__YT_MAC_UPDATE_CONFIG__ && window.__YT_MAC_UPDATE_CONFIG__({{ sponsorblockEnabled: {} }});",
                        enabled
                    ));
                } else if id == menus.toggle_hybrid_player.id() {
                    let enabled = menus.toggle_hybrid_player.is_checked();
                    {
                        let mut cfg = app_config.lock().unwrap();
                        cfg.hybrid_player_enabled = enabled;
                        let _ = cfg.save();
                    }
                    let _ = webview.evaluate_script(&format!(
                        "window.__YT_MAC_UPDATE_CONFIG__ && window.__YT_MAC_UPDATE_CONFIG__({{ hybridPlayerEnabled: {} }});",
                        enabled
                    ));
                } else if id == menus.toggle_hide_shorts.id() {
                    let enabled = menus.toggle_hide_shorts.is_checked();
                    {
                        let mut cfg = app_config.lock().unwrap();
                        cfg.hide_shorts = enabled;
                        let _ = cfg.save();
                    }
                    let _ = webview.evaluate_script(&format!(
                        "window.__YT_MAC_UPDATE_CONFIG__ && window.__YT_MAC_UPDATE_CONFIG__({{ hideShorts: {} }});",
                        enabled
                    ));
                } else if id == menus.toggle_ad_tracking.id() {
                    let enabled = menus.toggle_ad_tracking.is_checked();
                    {
                        let mut cfg = app_config.lock().unwrap();
                        cfg.ad_tracking_enabled = enabled;
                        let _ = cfg.save();
                    }
                    let _ = webview.evaluate_script(&format!(
                        "window.__YT_MAC_UPDATE_CONFIG__ && window.__YT_MAC_UPDATE_CONFIG__({{ adTrackingEnabled: {} }});",
                        enabled
                    ));
                } else if id == menus.open_ad_log.id() {
                    ad_tracker.open_in_os();
                } else if id == menus.clear_ad_log.id() {
                    let _ = ad_tracker.clear();
                } else if id == menus.clear_browser_cache.id() {
                    let _ = webview.clear_all_browsing_data();
                    let it_cache = innertube_client.clone();
                    let sb_cache = sb_client.clone();
                    runtime.spawn(async move {
                        it_cache.clear_cache().await;
                        sb_cache.clear_cache().await;
                    });
                    let _ = webview.evaluate_script(
                        "try { sessionStorage.clear(); } catch(_) {} setTimeout(() => window.location.reload(), 400);",
                    );
                } else if id == menus.toggle_vietsub.id() {
                    let enabled = menus.toggle_vietsub.is_checked();
                    let sub_json = {
                        let mut cfg = app_config.lock().unwrap();
                        cfg.subtitle.enabled = enabled;
                        let _ = cfg.save();
                        serde_json::to_string(&cfg.subtitle).unwrap_or_else(|_| "{}".to_string())
                    };
                    let _ = webview.evaluate_script(&format!(
                        "window.__YT_MAC_SYNC_SUBTITLE_SETTINGS__ && window.__YT_MAC_SYNC_SUBTITLE_SETTINGS__({});",
                        sub_json
                    ));
                } else if id == menus.toggle_orig_sub.id() {
                    let enabled = menus.toggle_orig_sub.is_checked();
                    let sub_json = {
                        let mut cfg = app_config.lock().unwrap();
                        cfg.subtitle.bilingual = enabled;
                        let _ = cfg.save();
                        serde_json::to_string(&cfg.subtitle).unwrap_or_else(|_| "{}".to_string())
                    };
                    let _ = webview.evaluate_script(&format!(
                        "window.__YT_MAC_SYNC_SUBTITLE_SETTINGS__ && window.__YT_MAC_SYNC_SUBTITLE_SETTINGS__({});",
                        sub_json
                    ));
                } else if id == menus.toggle_sub_sidebar.id() {
                    let open = menus.toggle_sub_sidebar.is_checked();
                    let sub_json = {
                        let mut cfg = app_config.lock().unwrap();
                        cfg.subtitle.sidebar_open = open;
                        let _ = cfg.save();
                        serde_json::to_string(&cfg.subtitle).unwrap_or_else(|_| "{}".to_string())
                    };
                    let _ = webview.evaluate_script(&format!(
                        "window.__YT_MAC_SYNC_SUBTITLE_SETTINGS__ && window.__YT_MAC_SYNC_SUBTITLE_SETTINGS__({});",
                        sub_json
                    ));
                } else if id == menus.open_sub_cache_dir.id() {
                    subtitle_engine.open_cache_dir_in_os();
                } else if id == menus.clear_sub_cache.id() {
                    let sub_cache = subtitle_engine.clone();
                    runtime.spawn(async move {
                        sub_cache.clear_cache().await;
                    });
                    let _ = webview.evaluate_script(
                        "window.__YT_MAC_CLEAR_SUBTITLE_CACHE__ && window.__YT_MAC_CLEAR_SUBTITLE_CACHE__();",
                    );
                } else if id == menus.unload_whisper.id() {
                    let sub_engine = subtitle_engine.clone();
                    runtime.spawn(async move {
                        sub_engine.unload_stt_now().await;
                    });
                }
            }
            _ => {}
        }
    });
}
