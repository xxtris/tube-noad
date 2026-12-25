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

## Architecture & How It Works

1. **Hybrid Fast Player + Auto-Fallback (`src/innertube.rs` + `assets/scripts/hybrid_player.js`):**
   * Keeps YouTube's official Home, Search, Recommendations, Comments, and Google Sign-In UI intact while replacing the video player with a fast single-element **HTML5 MediaSource (MSE) + `sidx`** player backed by Rust's `IOS` InnerTube stream extractor (delivered over IPC — zero CORS/ATS issues, zero 5–10s server-side Web throttling, zero ads).
   * Supports 1080p/720p/480p/360p quality switching, playback speed, Picture-in-Picture, Fullscreen, keyboard shortcuts (`Space`, `J`/`K`/`L`, `←`/`→`, `M`, `F`), and SponsorBlock.
   * **Automatic Fallback:** Livestreams, DRM/members-only videos, or any extraction/media error seamlessly fall back to YouTube's native `#movie_player` (with AdBlock active), and users can toggle Hybrid Player on/off anytime from the **AdBlock** menu or the player's **Native** button.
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
4. **Native Desktop Experience & Local Diagnostic Tracking (`src/menu.rs`, `src/config.rs`, `src/tracker.rs`):**
   * Native macOS and Windows menu bars (`Cmd`/`Ctrl` shortcuts, AdBlock/SponsorBlock/Hide Shorts toggles) and custom Dock/Taskbar icons.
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
│   ├── icon.icns                  # Retina macOS icon (.app bundle)
│   ├── icon.ico                   # Multi-size Windows icon (.exe)
│   ├── content_rules.json         # WebKit CSS Content Blocker rules
│   └── scripts/
│       ├── adblock_inject.js      # JSON pruning, anti-adblock & tracker
│       └── sponsorblock.js        # IPC bridge & SponsorBlock skipper
└── src/
    ├── main.rs                    # Event loop, WebView, IPC, --test-url
    ├── blocker.rs                 # macOS WKContentRuleList loader
    ├── sponsorblock.rs            # SponsorBlock API client (reqwest + tokio)
    ├── tracker.rs                 # Local JSONL ad/anti-adblock logger
    ├── menu.rs                    # Cross-platform menu bar (muda)
    └── config.rs                  # Persistent JSON configuration
```

## Build, Test & Package

### Prerequisites
* **macOS** (Apple Silicon / Intel — built-in `WKWebView`) or **Windows 10/11** (built-in WebView2)
* Rust toolchain (`brew install rust` on macOS or [rustup](https://rustup.rs))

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
