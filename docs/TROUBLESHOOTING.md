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
