# TubeNoad

**English** | [Tiếng Việt](README.vi.md)

**TubeNoad** is a lightweight native desktop YouTube application for **macOS & Windows** written in **Rust** (using `WKWebView` on macOS and `WebView2` on Windows via `tao` + `wry`). It removes YouTube ads and skips sponsored segments while keeping **100% of YouTube's official UI and features** (Google Sign-In, recommendations, comments, Shorts, Live Chat, 4K/HDR, Picture-in-Picture, and hardware media keys).

## Download (Latest Build)

Every push to `main` automatically builds and updates the latest macOS and Windows packages via GitHub Actions:

| Platform | Download | Quick Install |
|---|---|---|
| **macOS (Apple Silicon)** | [TubeNoad-macOS-arm64.zip](https://github.com/xxtris/tube-noad/releases/latest/download/TubeNoad-macOS-arm64.zip) | Unzip and drag `TubeNoad.app` into `/Applications` |
| **Windows (x64)** | [TubeNoad-Windows-x64.zip](https://github.com/xxtris/tube-noad/releases/latest/download/TubeNoad-Windows-x64.zip) | Unzip and run `TubeNoad.exe` |

> View all releases at [GitHub Releases](https://github.com/xxtris/tube-noad/releases).
>
> **Mobile & Android TV version:** Looking for **Android, iOS, or Android TV (Xiaomi Mi Box S)**? Check out **[TubeNoadMobileTV](https://github.com/xxtris/tube-noad-mtv)**.

## Architecture & How It Works

1. **Hybrid Fast Player + Seamless Instant-Start Handoff (`src/innertube.rs` + `assets/scripts/hybrid_player.js`):**
   * Keeps YouTube's official Home, Search, Recommendations, Comments, and Google Sign-In UI intact while starting playback in **~1.5–2.5s** via a YouTube-styled **HTML5 MediaSource (MSE) + `sidx`** player backed by Rust's `IOS` InnerTube extractor over IPC (zero CORS/ATS blocks, zero ads, bypasses YouTube Web's 5–10s server-side buffering penalty).
   * While you watch the first ~8–12 seconds, YouTube's native `#movie_player` silently warms up muted in the background; once buffered (`readyState = 4` + ≥ 2.5s ahead), TubeNoad phase-locks both streams (`≤ 45ms`) and performs a **180ms equal-power (`cos`/`sin`) audio + visual crossfade** directly onto the live native video (zero black flash, zero 40s PO-Token `403` cutoff, full Watch History & CC).
   * Includes YouTube-authentic SVG controls: **Subtitles/CC (`C`)**, **Theater Mode (`T`)**, **Fullscreen (`F`, persists seamlessly across handoff)**, **PiP**, Quality & Speed settings, SponsorBlock, and an on/off menu toggle in **AdBlock**.
2. **WebKit Native Layer (`src/blocker.rs` + `assets/content_rules.json`):**
   * Loads a native `WKContentRuleList` into `WKUserContentController` on macOS for fast cosmetic banner/ad-slot hiding and enables native element Fullscreen.
   * Intentionally avoids hard network-level domain blocking in `WKContentRuleList` to prevent triggering YouTube's `onerror` anti-adblock bait probes.
2. **JSON Pruning & Anti-Adblock Evasion (`assets/scripts/adblock_inject.js`):**
   * Injected at `AtDocumentStart` before YouTube's own scripts initialize.
   * Recursively deletes `adPlacements`, `playerAds`, `adSlots`, and `adBreakHeartbeatParams` (matching uBlock Origin's `json-prune` approach) across `ytInitialPlayerResponse`, `JSON.parse`, `Response.prototype.json`, `Response.prototype.text`, and `XMLHttpRequest.prototype.response`.
   * Masks patched functions via `Function.prototype.toString` (`maskAsNative`) so native-code integrity checks pass.
   * Fallback protection: automatically mutes, fast-forwards, clicks Skip buttons with full pointer/mouse events, restores audio afterward, hides Sponsored grid parent containers (`:has()`), and removes interruption snackbars (`<yt-ephemeral-actions>`, `<snackbar-view-model>`).
3. **SponsorBlock Integration (`src/sponsorblock.rs` + `assets/scripts/sponsorblock.js`):**
   * Async Rust backend queries `https://sponsor.ajay.app/api/skipSegments/{sha256_prefix}` using privacy-preserving SHA-256 hash prefixes with in-memory caching, and skips sponsor, self-promo, interaction, intro, and outro segments automatically.
4. **Multi-Language Subtitles, Offline Whisper AI & Transcript Sidebar (`src/subtitle.rs` + `src/stt.rs` + `assets/scripts/vietsub.js`):**
   * Dedicated **`Subtitles`** menu (separate from AdBlock) and compact `#bdff04` icon button on both Native YouTube and Fast Player bars.
   * **Per-video Source Language & Multi-Language Target Selector:** Dynamic **Source Language** dropdown (`Auto detect` + the video's actual caption tracks, always prioritizing human-written manual tracks over misdetected ASR) and **Target Language** selector (default Vietnamese, supporting 13 languages). Automatically skips translation when source and target languages match.
   * **4-tier free auto-fallback translation:** YouTube manual target track / native auto-translate (`&tlang=<lang>`) → **Microsoft Bing Translator v3 (LLM-powered)** → Google Translate GTX → **MyMemory**, with Viewer-First dynamic cursor priority and persistent per-`(video_id, source, target)` disk cache (`subtitles_cache/`, up to 100 files, 0ms reload).
   * **Offline Whisper AI Rolling STT (No-CC VODs):** When a VOD has no YouTube CC, lazily downloads `ggml-tiny-q5_1.bin` (~31 MB) once to disk, taps native `#movie_player`'s `ManagedMediaSource` / `MediaSource` audio (`audio/webm` Opus & `audio/mp4` AAC, lossless multi-part Cluster reassembly, bounded ≤ 18 MB RAM) with 1.5s PCM overlap and up to 120s lookahead using Apple Metal GPU / CPU, automatically unloads the model after 60s idle (or via menu) to prevent memory leaks, and automatically skips live streams.
   * **Independent Original & Translated Overlays:** Toggle each independently, customize text color, font size, background color & opacity, and **drag-and-drop** freely inside the video frame with saved positions.
   * **Timestamp Transcript Sidebar:** Dockable on the **Right** or **Directly Below the video** (with search & header moved to the bottom when docked below), independent Bilingual toggle, **Swap (`⇅`)** highlighted line (Translated ↔ Original), non-destructive right-side **`▶`** jump buttons (easy text selection/copy), isolated internal auto-scroll, and **Export (`.srt`, `.vtt`, `.txt`)** directly to Downloads.

### Subtitle Translation Demo

| Bilingual Overlays & Settings Popup | Timestamp Transcript Sidebar |
|---|---|
| ![Subtitle Settings Popup & Bilingual Overlays](docs/images/subtitle-settings-demo.jpg) | ![Timestamp Transcript Sidebar](docs/images/subtitle-sidebar-demo.jpg) |
5. **Native Desktop Experience & Local Diagnostic Tracking (`src/menu.rs`, `src/config.rs`, `src/tracker.rs`):**
   * Native macOS and Windows menu bars (`Cmd`/`Ctrl` shortcuts, AdBlock/SponsorBlock/Hybrid Player/Hide Shorts toggles), in-app navigation for **YouTube Music / YouTube Kids / YouTube Studio** with availability-aware **Back / Forward** header buttons, custom Dock/Titlebar/Taskbar icons, and a persistent Windows WebView2 profile in `%APPDATA%\tubenoad\webview2`.
   * **Local-only event log (`ad_events.jsonl`):** Records slipped ads (`ad_shown`), anti-adblock prompts (`interruption_detected`, `enforcement_popup`), and ≥ 4s playback stalls (`playback_delay`) locally for troubleshooting (`~/Library/Application Support/tubenoad/ad_events.jsonl` on macOS, `%APPDATA%\tubenoad\ad_events.jsonl` on Windows; auto-rotates at 2 MB). Nothing is sent to external servers.

## Project Structure

```text
TubeNoad/
├── Cargo.toml
├── build.rs                       # Embeds assets/icon.ico on Windows
├── README.md                      # English documentation
├── README.vi.md                   # Vietnamese documentation
├── .github/workflows/build.yml    # Automated macOS & Windows CI/CD
├── docs/
│   ├── TROUBLESHOOTING.md         # Engineering notes & fixes (English)
│   └── TROUBLESHOOTING.vi.md      # Engineering notes & fixes (Vietnamese)
├── scripts/
│   └── package_app.sh             # Builds & ad-hoc signs TubeNoad.app
├── assets/
│   ├── icon.png                   # 1024x1024 transparent PNG (macOS Dock)
│   ├── icon_256.png               # 256x256 RGBA PNG (Windows Titlebar/Taskbar)
│   ├── icon.icns                  # Retina macOS icon (.app bundle)
│   ├── icon.ico                   # Multi-size Windows icon (.exe Explorer)
│   ├── content_rules.json         # WebKit CSS Content Blocker rules
│   └── scripts/
│       ├── adblock_inject.js      # JSON pruning, anti-adblock, nav, Loop/PiP & tracker
│       ├── hybrid_player.js       # MSE + sidx Fast Player & seamless handoff
│       ├── sponsorblock.js        # IPC bridge & SponsorBlock skipper
│       └── vietsub.js             # Vietsub/Bilingual overlays, popup & transcript sidebar
└── src/
    ├── main.rs                    # Event loop, WebView, IPC, --test-url
    ├── blocker.rs                 # macOS WKContentRuleList loader
    ├── innertube.rs               # Rust IOS InnerTube extractor & chunk proxy
    ├── sponsorblock.rs            # SponsorBlock API client (reqwest + tokio)
    ├── stt.rs                     # Offline Whisper STT engine (Metal GPU / CPU, auto-unload)
    ├── subtitle.rs                # Multi-language subtitle extractor, translator & disk cache
    ├── tracker.rs                 # Local JSONL ad/anti-adblock logger
    ├── menu.rs                    # Cross-platform menu bar (muda)
    └── config.rs                  # Persistent JSON configuration
```

## Build, Test & Package

### Prerequisites
* **macOS** (Apple Silicon / Intel — built-in `WKWebView`) or **Windows 10/11** (built-in WebView2)
* Rust toolchain (`brew install rust` on macOS or [rustup](https://rustup.rs))
* `cmake` (`brew install cmake` on macOS — required to compile `whisper-rs-sys`)

### Run & Test
```bash
cargo test
cargo run --release
```

### Live Playback Diagnostic Mode
Verify playback latency, ads, and anti-adblock prompts directly against a live YouTube video (auto-exits after 14–18s):
```bash
cargo build
./target/debug/tubenoad --test-url 'https://www.youtube.com/watch?v=Ct6BUPvE2sM'
./target/debug/tubenoad --test-url 'https://www.youtube.com/results?search_query=ok&hl=vi' --test-spa
```

### Package Locally
* **macOS (`TubeNoad.app`):**
  ```bash
  ./scripts/package_app.sh
  # Output: dist/TubeNoad.app
  ```
* **Windows (`TubeNoad.exe`):**
  ```powershell
  cargo build --release
  # Output: target\release\tubenoad.exe
  ```

## Troubleshooting & Technical Notes
See [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) ([Tiếng Việt](docs/TROUBLESHOOTING.vi.md)) for detailed root-cause analyses of every YouTube ad-blocking and anti-adblock issue solved in TubeNoad.
