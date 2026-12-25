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

