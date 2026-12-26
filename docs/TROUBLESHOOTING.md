# TubeNoad — Troubleshooting & Engineering Notes

**English** | [Tiếng Việt](TROUBLESHOOTING.vi.md)

This document records the real-world technical issues encountered while building and testing **TubeNoad** on macOS (`WKWebView` + Rust) and Windows (`WebView2` + Rust), along with their root causes and verified fixes.

---

## Issue 1: Video Ads & Static "Sponsored" End-Cards Slipping Through on SPA Navigation

### Symptom
* Navigating to a video from search results or recommendations (SPA navigation) still displayed a full-player static "Sponsored / Visit site" ad screen with a **Skip >|** button even when `ytInitialPlayerResponse` was pruned.

### Root Cause
1. During SPA navigation, YouTube fetches player payloads via `fetch` (`Response.prototype.text()` / `.json()`) or `XMLHttpRequest` (`responseType = 'json'`, which bypasses `JSON.parse`), and nests `adPlacements` / `playerAds` inside child objects (`playerResponse`, `response`, `contents`, `onResponseReceivedEndpoints`).
2. End-card ads may use `.ad-interrupting` or `.ytp-ad-player-overlay` instead of `.ad-showing`.
3. Modern skip buttons can ignore synthetic `.click()` unless a full pointer/mouse event sequence is dispatched.

### Verified Fix (`assets/scripts/adblock_inject.js`)
* Implemented deep recursive pruning (`pruneAdsDeep`) across `ytInitialPlayerResponse`, `JSON.parse`, `Response.prototype.json`, `Response.prototype.text`, and `XMLHttpRequest.prototype.response`.
* Expanded active-ad detection (`ad-showing`, `ad-interrupting`, `.ytp-ad-player-overlay`, `.ytp-skip-ad-button`, `.ytp-ad-visit-advertiser-button`).
* Dispatched full pointer/mouse click sequences (`pointerdown` → `mousedown` → `pointerup` → `mouseup` → `click`) and saved/restored `video.muted` and `playbackRate` after ads end.

---

## Issue 2: "Experiencing interruptions?" Prompt & 3–5s Playback Penalty

### Symptom
* Opening a video caused a 3–5 second stall (sometimes resetting `currentTime` to `0.00` in `ad-created paused-mode`) and displayed an *"Experiencing interruptions? Find out why"* (Vietnamese: *"Bạn đang gặp sự cố gây gián đoạn?"*) banner.

### Root Causes (Verified via `--test-url` & `--test-spa`)
1. **Assigning `[]` instead of `delete`:** Setting `adPlacements = []`, `playerAds = []`, or `adSlots = []` leaves the property present, causing YouTube's player to enter `ad-created` and wait for a phantom ad slot.
2. **Hard network blocking in `WKContentRuleList` & `#player-ads` CSS hiding:** Blocking `doubleclick.net`, `googlesyndication.com`, `/youtubei/v1/log_event`, or `/api/stats/atr` at the network layer triggers `<script>`/`<img>` `onerror` bait checks; hiding `#player-ads` triggers computed-style anti-adblock checks.
3. **Monkey-patch detection via `Function.prototype.toString`:** Overwriting `JSON.parse` or `Response.prototype.*` without preserving `[native code]` in `.toString()` is detectable.
4. **New web-component toast container:** YouTube renders the interruption banner inside `<yt-ephemeral-actions class="ytEphemeralActionsHost">` wrapping `<snackbar-view-model>` (`.snackbarViewModelEngagementBarWrapper`) with localized text and no `<a>` link.

### Verified Fix
1. Always `delete` `adPlacements`, `playerAds`, `adSlots`, `adBreakHeartbeatParams`, `adBreakParams`, and `adParams` (matching uBlock Origin's `json-prune`).
2. Mask all patched native functions using a `WeakMap` + `Function.prototype.toString` (`maskAsNative`).
3. Keep `assets/content_rules.json` cosmetic-only (`css-display-none`) and **never** hide `#player-ads`.
4. Hide `<yt-ephemeral-actions>`, `.ytEphemeralActionsHost`, `<snackbar-view-model>`, and `.snackbarViewModelEngagementBarWrapper` via CSS & JS (matching both English `"experiencing interruptions"` and Vietnamese `"gián đoạn"`).

### Measured Before / After (`Ct6BUPvE2sM`)
* **Before:** `[+2344ms]` brief start → `[+7730ms]` `SNACKBAR-VIEW-MODEL` → `[+12502ms]` stalled at `t=0.00` (`ad-created`, `paused-mode`).
* **After:** `[+1956ms]` playback starts smoothly → `[+12502ms]` playing at `t=11.25s`, `ad=false`, `interrupt=false`, no `ad-created`.

---

## Issue 3: SponsorBlock Triggering During Active Ads

### Fix (`assets/scripts/sponsorblock.js`)
* Exposed `window.__YT_MAC_IS_AD_ACTIVE__()` from `adblock_inject.js` and gated SponsorBlock's `checkAndSkip()` so it never seeks during an active ad.

---

## Issue 4: Empty Grid Slots Left by Hidden Sponsored Cards

### Fix
* Added CSS `:has()` rules in `adblock_inject.js` to collapse the parent grid item:
  ```css
  ytd-rich-item-renderer:has(ytd-ad-slot-renderer),
  ytd-rich-item-renderer:has(ad-slot-renderer) {
    display: none !important;
  }
  ```

---

## Issue 5: Live Diagnostic Verification (`--test-url` & `--test-spa`)

### Solution (`src/main.rs`)
* Added `--test-url <URL>` and `--test-spa` CLI flags backed by a `debug_log` IPC channel to measure exact time-to-play, active ad states, and interruption DOM elements automatically before auto-exiting.

---

## Issue 6: Custom macOS & Windows Icons

### Solution
1. Used edge BFS flood-fill (Swift/CoreGraphics) to remove only the outer white background while preserving inner white shield details, exporting a padded 1024×1024 transparent `assets/icon.png`.
2. Generated Retina `assets/icon.icns` (`sips` + `iconutil`) for `TubeNoad.app` and multi-size `assets/icon.ico` (`16`–`256px`) embedded via `build.rs` (`winresource`) for `TubeNoad.exe`.
3. Set the runtime macOS Dock icon via `NSApplication::sharedApplication(mtm).setApplicationIconImage(...)`.

---

## Issue 7: Google Sign-In & Copy/Paste in `WKWebView`

### Solution
* Set standard platform `User-Agent` strings (Safari on macOS, Chrome on Windows) so Google OAuth works cleanly.
* Registered a standard macOS `Edit` submenu (`PredefinedMenuItem::{undo,redo,cut,copy,paste,select_all}`) in `muda` so `Cmd+C`/`Cmd+V`/`Cmd+A` work inside YouTube search and comments.

---

## Issue 8: Bypassing YouTube's 5–10s Server-Side Buffering Penalty & 40s `IOS` PO-Token Cutoff

### Findings
1. **Server-side throttle on `WEB`:** Even with client-side anti-adblock neutralized (`onAbnormalityDetected` proxied, `/get_watch` pruned), YouTube's servers still throttle `readyState` at `0` for 4–10 seconds on flagged sessions/monetized videos.
2. **`IOS` InnerTube delivers clean streams in ~450ms** (`ANDROID_VR`, `TVHTML5`, `WEB_EMBED` return `LOGIN_REQUIRED`/`403`), **but** without a PO Token `googlevideo.com` returns `HTTP 403 Forbidden` around segment 8 (~35–40s).
3. **`fetch()` to `http://127.0.0.1` or custom schemes (`tubenoad://`)** from `https://www.youtube.com` fails in `WKWebView` (`Load failed` due to ATS/Mixed Content/CORS).
4. **ISO BMFF `sidx` offset gotcha:** `reference_count` is at byte offset `30` (version 0) / `38` (version 1); bytes `28–29` / `36–37` are `reserved` (`0`).

### Verified Solution (`src/innertube.rs` + `assets/scripts/hybrid_player.js`)
* **IPC Media Delivery:** Rust fetches `IOS` adaptive fMP4 (`avc1` + `mp4a.40.2`) segments with retries and sends base64 chunks over `wry` IPC directly to a single-element HTML5 **MSE + `sidx`** player — zero CORS/ATS/open-port issues.
* **Instant-Start Handoff:** Fast Player plays immediately from `0:00` (~1.5–2.5s) while native `#movie_player` silently warms up muted in the background. Once native reaches `readyState = 4` with ≥ 2.5s buffered ahead (~8–12s, well before the 40s `403` cutoff), TubeNoad hands off seamlessly to native YouTube for unlimited playback.

---

## Issue 9: Seamless Handoff Polish (Audio, Black Flash, Fullscreen/Theater/CC, Trusted Types, Memory Leaks)

* **Audio stutter/break on handoff:** Fixed by waiting for `readyState >= 4` + ≥ 2.5s native buffer, pre-warming native audio at `volume = 0`, phase-locking both videos within `≤ 45ms` via gentle `playbackRate` nudging (`±0.12`), and running a **180ms equal-power (`cos`/`sin`) audio crossfade**.
* **Black flash during fade:** Caused by hiding `.html5-video-container` while fading `#__yt_mac_hybrid_root__`. Fixed by excluding `:not(.html5-video-container)` in the overlay CSS so the phase-locked native video stays painted underneath.
* **Trusted Types CSP (`require-trusted-types-for 'script'`):** Setting `el.innerHTML = '<svg>...'` throws on `youtube.com`. Fixed by constructing all YouTube SVG icons via `document.createElementNS('http://www.w3.org/2000/svg', ...)`.
* **Fullscreen / Theater / CC persistence:** Instead of calling `root.requestFullscreen()`, trigger YouTube's native `.ytp-fullscreen-button`, `.ytp-size-button`, and `.ytp-subtitles-button` so `ytd-watch-flexy` stays 100% synchronized before and after handoff.
* **Memory leak prevention:** Clear `window.__YT_MAC_HYBRID_SEEK__ = null`, explicitly `abort()` / `removeSourceBuffer()` / `endOfStream()` on MSE `SourceBuffer`s, cancel `activeLockTimer` & `activeCrossfadeRaf` on teardown, and evict/cap Rust's `InnerTubeClient` cache to 64 entries.

---

## Issue 10: Google Sign-In Blocked & Blank White Page on Launch

### Root Cause
1. Injected scripts were running on `accounts.google.com` during OAuth login, interfering with Google's BotGuard/Trusted Types checks.
2. In `wry` 0.47 on macOS (`WKWebView`), `with_new_window_req_handler` is invoked for **every non-main-frame navigation** (including hidden `<iframe>` loads). Matching `url.contains("youtube.com")` hijacked YouTube's hidden `accounts.youtube.com/accounts/CheckConnection` iframe and loaded that blank frame into the main window.

### Verified Solution
* Scope all injected scripts strictly to `youtube.com` / `youtubekids.com` (`if (!/(^|\.)youtube\.com$|(^|\.)youtubekids\.com$/.test(location.hostname)) return;`) so `accounts.google.com` stays 100% untouched.
* Return `true` in `with_new_window_req_handler` for `accounts.youtube.com`, `accounts.google.com`, and `about:` so auth helper iframes load normally without hijacking the main window.

---

## Issue 11: YouTube Music / YouTube Kids Navigation & Back/Forward UI Buttons

### Solution
* Hook `window.open` (strictly for top-level `_blank` calls to another YouTube family host) and capture-phase `<a>` clicks so **YouTube Music**, **YouTube Kids**, and **YouTube Studio** open in-app.
* Mount availability-aware **Back (`←`) / Forward (`→`)** buttons cleanly per site: flanking the YouTube logo in `ytd-masthead #start` on `www.youtube.com`, inline inside `ytmusic-nav-bar .left-content` on YouTube Music (so bottom player controls are never obscured), and top-center on YouTube Kids.

---

## Issue 12: Video Reloads When Expanding from Miniplayer

### Root Cause
Leaving `/watch` cleared `handedOffVideoId`, so clicking Expand on YouTube's Miniplayer (`ytd-miniplayer[active]`) caused Fast Player to treat the already-playing video as brand new and reload it.

### Solution (`assets/scripts/hybrid_player.js`)
* Preserve `handedOffVideoId` while `ytd-miniplayer[active]` is present.
* Before launching Fast Player, check whether native `#movie_player` is already loaded and playing the target `video_id` (`readyState >= 2 && currentTime > 0.3 && !isNativeAd`) and skip Fast Player if so.

---

## Issue 13: Live Stream Hijacked to `/live_chat` & Missing Live Chat Panel

### Root Cause
1. `window.open` hook ignored the `target` parameter (`"chatframe"`) and redirected the main window to `/live_chat`.
2. Even after fixing `window.open`, returning `false` in `wry`'s `with_new_window_req_handler` on macOS cancelled `<iframe id="chatframe">` because `wry` routes **all** `!is_main_frame` navigations through `new_window_req_handler`, leaving the chat panel stuck at `about:blank`.

### Verified Solution (`src/main.rs` + `assets/scripts/adblock_inject.js` + `assets/scripts/hybrid_player.js` + `src/innertube.rs`)
* Restrict `window.open` interception to `window === window.top`, `!target || target === '_blank'`, and cross-host YouTube app URLs (never `/live_chat` or named iframe targets).
* Return `true` in `with_new_window_req_handler` for `https://www.youtube.com/live_chat*`, `https://www.youtube.com/embed/`, `about:*`, and `accounts.youtube.com` / `accounts.google.com` so embedded iframes load natively.
* Guard `hybrid_player.js` with `if (window !== window.top) return;`, skip Fast Player when `nativeData.isLive` or Rust `is_live` is `true`, and let live streams play directly on YouTube's native player.

---

## Issue 14: Windows Titlebar/Taskbar Icon Missing & WebView2 Data Folder

### Root Cause
`winresource` in `build.rs` only embeds the `.ico` into the `.exe` resource table (for File Explorer). On Windows, `tao` does not automatically apply the `.exe` icon to the window titlebar or taskbar unless `with_window_icon` and `with_taskbar_icon` are explicitly provided. Additionally, without an explicit `WebContext` data directory, WebView2 creates a `.WebView2` folder next to `TubeNoad.exe` (which fails in read-only directories like `Program Files`).

### Verified Solution (`src/main.rs`, `build.rs`, `Cargo.toml`, `src/tracker.rs`)
* Fail fast in `build.rs` (`res.compile().expect(...)`) with `cargo:rerun-if-changed=assets/icon.ico` so CI always embeds the File Explorer icon.
* Embed a crisp 256×256 `assets/icon_256.png`, decode it via `png` on Windows, and pass it to both `WindowBuilder::with_window_icon` and `WindowBuilderExtWindows::with_taskbar_icon`.
* Configure `wry::WebContext::new(Some(%APPDATA%\tubenoad\webview2))` on Windows so sign-in sessions persist across `.exe` updates and work from read-only directories.
* Open external links and logs on Windows with `CREATE_NO_WINDOW` (`0x0800_0000`) and `rundll32 url.dll,FileProtocolHandler` (prevents black console flashes and `&` URL truncation).

---

## Issue 15: "If playback doesn't begin shortly, try restarting your device." (MSE Deadlock)

### Root Cause
When opening mid-video URLs (`&t=29s`, `&t=349s`) or hitting an `IOS` InnerTube `403` fallback, setting `nativeVideo.currentTime = resumeAt` directly while `nativeVideo.readyState < 2` deadlocked YouTube's internal MSE buffer loader at `readyState = 1` / `buffering-mode` (`pState = 3`) for >8s.

### Verified Solution (`assets/scripts/hybrid_player.js`)
* Use YouTube's official `nativePlayer.seekTo(sec, true)` and `nativePlayer.playVideo()` during handoff/fallback; if `nativeVideo.readyState < 2`, defer the seek until `loadeddata`.
* Skip Fast Player when the URL starts at `&t >= 20s` so native `#movie_player` starts cleanly at the requested timestamp without an immediate `403` fallback.

---

## Issue 16: macOS Microphone Permission & Clear Browser Cache

* **Microphone / Voice Search (`scripts/package_app.sh`):** Added `NSMicrophoneUsageDescription` and `NSSpeechRecognitionUsageDescription` to `Info.plist` so macOS displays the Microphone permission prompt and lists TubeNoad under **System Settings → Privacy & Security → Microphone**.
* **Clear Browser Cache (`src/menu.rs`, `src/main.rs`):** Added **Clear Cache & Cookies** under the **AdBlock** menu calling `webview.clear_all_browsing_data()`, clearing Rust InnerTube/SponsorBlock caches, and reloading YouTube cleanly.

---

## Issue 17: Vietsub Subtitles, Google `HTTP 429` Fallback & Sidebar UX

### Key Findings & Solutions (`src/subtitle.rs`, `assets/scripts/vietsub.js`, `src/menu.rs`)
1. **Google Translate GTX `HTTP 429` Rate Limits:** Rapid batching against `translate.googleapis.com` triggers temporary IP `429` blocks (also affecting YouTube `&tlang=vi`). Solved with a **4-tier free fallback chain**: YouTube manual `vi` / `&tlang=vi` → **Microsoft Bing Translator v3** (`https://www.bing.com/ttranslatev3`, LLM-powered, ≤ 880 chars/batch with auto-refreshed tokens) → Google GTX → **MyMemory**. Disk cache (`subtitles_cache/`, up to 100 videos) is only written when translation actually succeeds, and JS memory cache only short-circuits on `status === 'ready'`.
2. **Bilingual Original Language Preservation:** Selecting a manual `vi` track as `source` made `original === translated` and hid original text. Fixed by always selecting the original spoken language track as `source`, allowing independent **Vietsub** and **Original** overlays (each with its own color, size, background, and clamped drag-and-drop position persisted in `config.json`).
3. **Delhi Modern Player Bar Mounting:** In YouTube's Delhi Modern UI, `.ytp-miniplayer-button` / `.ytp-size-button` sit inside nested containers under `.ytp-right-controls`. Always insert custom buttons into `(insertBeforeEl && insertBeforeEl.parentNode) || rightControls` with compact `34×34px` circular chips so adjacent badges (like `4K`) are never clipped.
4. **Sidebar Scroll Isolation & Clean Text:** Replaced `el.scrollIntoView()` with `list.scrollTo({ top: targetTop })` so sidebar auto-scroll never shifts the outer YouTube page; stripped ASR `>>` / `>>>` chevrons; moved seek to a dedicated right-side `▶` button so users can select/copy subtitle text freely; and added `.srt`/`.vtt`/`.txt` export via Rust IPC to `dirs::download_dir()`.

---

## Issue 18: Offline Whisper Rolling STT, WebM Multi-Part MSE Reassembly & Source Language Priority

### Key Findings & Solutions (`src/stt.rs`, `src/subtitle.rs`, `assets/scripts/adblock_inject.js`, `assets/scripts/vietsub.js`)
1. **Unlimited Full-Video STT Without IOS `403` Cutoff:** Fetching audio via `IOS` InnerTube hits YouTube's PO-Token `403` wall after ~35–40s (stopping transcription after ~10 sentences). Solved by tapping native `#movie_player`'s authenticated audio stream via `MediaSource.prototype.addSourceBuffer` **and** `ManagedMediaSource.prototype.addSourceBuffer` (Safari/WKWebView uses `ManagedMediaSource` + `audio/webm; codecs="opus"`), tagging Fast Player's own `MediaSource` with `__ytMacHybridMs = true` so it is ignored, and decoding via `AudioContext.decodeAudioData()` → 16 kHz mono Int16 PCM.
2. **WebM Multi-Part `appendBuffer` Corruption (`Decoding failed` after 10s):** From `t >= 20s`, YouTube streams each 10s WebM Cluster in ~12 smaller `appendBuffer` slices; continuation slices lack the `0x1F 0x43 0xB6 0x75` Cluster header. Assigning `sb.buffered.end` and deduplicating dropped mid-cluster slices and broke `decodeAudioData()`. Fixed by starting a new segment only on true segment headers (`0x1F 0x43 0xB6 0x75` WebM Cluster or `tfdt` fMP4), losslessly appending all continuation slices to `activeChunk.parts`, waiting until each Cluster is settled (`complete` or ≥ 350ms idle), and prepending a 1.5s PCM tail (`48 KB`) between contiguous windows (preferring the longer sentence on overlap merge).
3. **Strict Memory Lifecycle & Live Stream Guard:** `WhisperSttEngine` downloads `ggml-tiny-q5_1.bin` (~31 MB) once via atomic `.part` rename, lazy-loads `WhisperContext` (Metal GPU on macOS), drops `WhisperState` after each window, auto-unloads after 60s idle (or immediately when all subtitle toggles are off / via **Subtitles → Giải phóng RAM mô hình Whisper**), and skips both Whisper STT and MSE audio tapping on active live streams (`isLiveStream()` / `.ytp-live`).
4. **Multi-Language Support & Manual-Over-ASR Source Priority:** Added per-video dynamic **Source Language** (`Auto detect` + video tracks) and **Target Language** (13 languages, default `vi`) dropdowns, skipping translation whenever source and target match (both CC and Whisper auto-detected language). Always prioritize human-written manual tracks over auto-generated ASR (fixing music videos like `SX_ViT4Ra7k` where YouTube's ASR misdetected Japanese singing as Indonesian `a.id`), and match Chinese variants (`zh` / `zh-CN` ↔ `zh-Hans` / `zh-Hant`) plus title script detection.




