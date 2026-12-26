(function () {
  'use strict';

  // Never touch non-YouTube origins (critical so accounts.google.com login/BotGuard stays 100% pristine)
  if (!/(^|\.)youtube\.com$|(^|\.)youtubekids\.com$/.test(window.location.hostname)) return;

  if (window.__YT_MAC_ADBLOCK_LOADED__) return;
  window.__YT_MAC_ADBLOCK_LOADED__ = true;

  window.__YT_MAC_CONFIG__ = Object.assign(
    {
      adblockEnabled: true,
      sponsorblockEnabled: true,
      hideShorts: false,
      adTrackingEnabled: true,
      hybridPlayerEnabled: true,
    },
    window.__YT_MAC_CONFIG__ || {}
  );

  // Restore any menu toggles changed during this app session so Cmd+R / Reload never resets them
  try {
    const rawOverride = window.localStorage.getItem('__yt_mac_cfg_override__');
    if (rawOverride) {
      const parsed = JSON.parse(rawOverride);
      if (parsed && parsed.bootId === window.__YT_MAC_BOOT_ID__ && parsed.config) {
        Object.assign(window.__YT_MAC_CONFIG__, parsed.config);
      }
    }
  } catch (_) {}

  // Local diagnostic event reporter (deduplicated with 10s cooldown per event+video)
  const trackedCooldowns = new Map();
  function currentVideoId() {
    try {
      const u = new URL(window.location.href);
      if (u.pathname === '/watch') return u.searchParams.get('v');
      if (u.pathname.startsWith('/shorts/')) return u.pathname.split('/')[2] || null;
    } catch (_) {}
    return null;
  }

  function trackAdEvent(eventType, extra) {
    if (!window.__YT_MAC_CONFIG__.adTrackingEnabled) return;
    if (!window.ipc || typeof window.ipc.postMessage !== 'function') return;

    const vid = currentVideoId() || 'none';
    const key = `${eventType}:${vid}`;
    const now = Date.now();
    const last = trackedCooldowns.get(key) || 0;
    if (now - last < 10000) return;
    trackedCooldowns.set(key, now);

    try {
      const player = document.querySelector('#movie_player');
      window.ipc.postMessage(
        JSON.stringify(
          Object.assign(
            {
              type: 'ad_event',
              event_type: eventType,
              video_id: vid === 'none' ? null : vid,
              url: window.location.href,
              player_classes: player ? player.className : null,
            },
            extra || {}
          )
        )
      );
    } catch (_) {}
  }

  // Disguise patched functions so native-code checks (fn.toString()) pass
  const nativeFnMap = new WeakMap();
  const origFnToString = Function.prototype.toString;
  Function.prototype.toString = function () {
    if (nativeFnMap.has(this)) {
      return nativeFnMap.get(this);
    }
    return origFnToString.apply(this, arguments);
  };
  nativeFnMap.set(Function.prototype.toString, origFnToString.call(origFnToString));

  function maskAsNative(wrapper, original) {
    try {
      nativeFnMap.set(wrapper, origFnToString.call(original));
    } catch (_) {}
    return wrapper;
  }

  // 0a. Neutralize YouTube's anti-adblock abnormality handler (Promise.prototype.then)
  try {
    window.Promise.prototype.then = new Proxy(window.Promise.prototype.then, {
      apply(target, thisArg, argArray) {
        const onFulfilled = argArray && argArray[0];
        if (
          window.__YT_MAC_CONFIG__.adblockEnabled &&
          typeof onFulfilled === 'function' &&
          origFnToString.call(onFulfilled).includes('onAbnormalityDetected')
        ) {
          argArray[0] = function () {};
        }
        return Reflect.apply(target, thisArg, argArray);
      },
    });
  } catch (_) {}

  // 0b. Boost YouTube's artificial anti-adblock setTimeout (uBO nano-stb)
  const origSetTimeout = window.setTimeout;
  const MINIFIED_RESOLVE_RE = /^(\(\)=>\{[a-zA-Z_$][\w$]*\(\)\}|function\(\)\{[a-zA-Z_$][\w$]*\(\)\})$/;
  window.setTimeout = maskAsNative(function setTimeout(fn, delay) {
    if (
      window.__YT_MAC_CONFIG__.adblockEnabled &&
      typeof fn === 'function' &&
      typeof delay === 'number' &&
      delay >= 1000
    ) {
      try {
        const src = origFnToString.call(fn).replace(/\s+/g, '');
        if (
          src.includes('resolve(1)') ||
          src.includes('resolve(true)') ||
          (delay === 17000 && src.includes('[nativecode]')) ||
          (delay >= 4500 && delay <= 10000 && location.pathname === '/watch' && MINIFIED_RESOLVE_RE.test(src))
        ) {
          const rest = Array.prototype.slice.call(arguments, 2);
          return origSetTimeout.apply(this, [fn, Math.max(1, Math.round(delay * 0.001)), ...rest]);
        }
      } catch (_) {}
    }
    return origSetTimeout.apply(this, arguments);
  }, origSetTimeout);

  // Exact keys uBlock Origin's json-prune strips (do NOT delete adBreakHeartbeatParams)
  const AD_KEYS = new Set([
    'adPlacements',
    'playerAds',
    'adSlots',
  ]);

  const AD_STRING_MARKERS = [
    '"adPlacements"',
    '"playerAds"',
    '"adSlots"',
  ];

  function isPlayerApiUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return (
      url.includes('/youtubei/v1/player') ||
      url.includes('/youtubei/v1/get_watch') ||
      url.includes('/youtubei/v1/next') ||
      url.includes('/youtubei/v1/resolve_url') ||
      url.includes('/watch?') ||
      url.includes('/playlist?')
    );
  }

  function hasAdMarker(text) {
    if (typeof text !== 'string') return false;
    for (const marker of AD_STRING_MARKERS) {
      if (text.includes(marker)) return true;
    }
    return false;
  }

  function pruneAdsDeep(node, depth = 0) {
    if (!window.__YT_MAC_CONFIG__.adblockEnabled) return node;
    if (!node || typeof node !== 'object' || depth > 12) return node;

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        pruneAdsDeep(node[i], depth + 1);
      }
      return node;
    }

    for (const key of Object.keys(node)) {
      if (AD_KEYS.has(key)) {
        delete node[key];
      } else if (
        key === 'playerResponse' ||
        key === 'response' ||
        key === 'args' ||
        key === 'raw_player_response' ||
        key === 'contents' ||
        key === 'engagementPanels' ||
        key === 'onResponseReceivedEndpoints' ||
        key === 'watchNextResponse' ||
        key === 'playerOverlays'
      ) {
        pruneAdsDeep(node[key], depth + 1);
      }
    }

    return node;
  }

  // 1. Intercept window.ytInitialPlayerResponse (delete ad keys before YouTube reads it)
  try {
    let initialPlayerResponse = window.ytInitialPlayerResponse
      ? pruneAdsDeep(window.ytInitialPlayerResponse)
      : undefined;

    Object.defineProperty(window, 'ytInitialPlayerResponse', {
      configurable: true,
      get() {
        return initialPlayerResponse;
      },
      set(val) {
        initialPlayerResponse = pruneAdsDeep(val);
      },
    });
  } catch (_) {}

  // 2. Patch JSON.parse (masked as native) to strip ad keys from XHR/SPA payloads
  const origParse = JSON.parse;
  JSON.parse = maskAsNative(function parse(text, reviver) {
    const parsed = origParse.call(this, text, reviver);
    if (window.__YT_MAC_CONFIG__.adblockEnabled && hasAdMarker(text)) {
      return pruneAdsDeep(parsed);
    }
    return parsed;
  }, origParse);

  // 3. Patch Response.prototype.json and Response.prototype.text (masked as native)
  const origJson = Response.prototype.json;
  Response.prototype.json = maskAsNative(function json() {
    const url = this.url || '';
    const promise = origJson.apply(this, arguments);
    if (window.__YT_MAC_CONFIG__.adblockEnabled && isPlayerApiUrl(url)) {
      return promise.then((data) => pruneAdsDeep(data));
    }
    return promise;
  }, origJson);

  const origText = Response.prototype.text;
  Response.prototype.text = maskAsNative(function text() {
    const url = this.url || '';
    const promise = origText.apply(this, arguments);
    if (window.__YT_MAC_CONFIG__.adblockEnabled && isPlayerApiUrl(url)) {
      return promise.then((txt) => {
        if (!hasAdMarker(txt)) return txt;
        try {
          const obj = origParse(txt);
          pruneAdsDeep(obj);
          return JSON.stringify(obj);
        } catch (_) {
          return txt;
        }
      });
    }
    return promise;
  }, origText);

  // 3b. Patch XMLHttpRequest.prototype.response (covers responseType === 'json' during SPA navigation)
  try {
    const xhrRespDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'response');
    if (xhrRespDesc && typeof xhrRespDesc.get === 'function') {
      const origXhrRespGet = xhrRespDesc.get;
      Object.defineProperty(XMLHttpRequest.prototype, 'response', {
        configurable: true,
        enumerable: xhrRespDesc.enumerable,
        get: maskAsNative(function response() {
          const val = origXhrRespGet.call(this);
          if (
            window.__YT_MAC_CONFIG__.adblockEnabled &&
            val &&
            typeof val === 'object' &&
            isPlayerApiUrl(this.responseURL)
          ) {
            return pruneAdsDeep(val);
          }
          return val;
        }, origXhrRespGet),
      });
    }
  } catch (_) {}

  // 3c. Bounded MSE Audio Tap (<= 18 MB RAM) for unlimited full-video Whisper STT when video has no CC
  // Reuses native #movie_player's authenticated audio/webm or audio/mp4 buffer -> ZERO HTTP 403 cutoff, ZERO extra bandwidth!
  if (window === window.top && window.location.hostname === 'www.youtube.com' && typeof MediaSource !== 'undefined') {
    const MAX_MSE_AUDIO_BYTES = 18 * 1024 * 1024;
    const mseState = {
      videoId: null,
      initSegment: null,
      timescale: 44100,
      chunks: [], // { startSec, parts: Uint8Array[], byteLength, complete, lastUpdatedMs }
      activeChunk: null,
      totalBytes: 0,
      seenMimes: [],
      appendCalls: 0,
    };

    function resetMseAudioForVideo(vid) {
      mseState.videoId = vid;
      mseState.initSegment = null;
      mseState.timescale = 44100;
      mseState.chunks = [];
      mseState.activeChunk = null;
      mseState.totalBytes = 0;
    }

    function findBoxOffset(u8, fourcc) {
      const b0 = fourcc.charCodeAt(0);
      const b1 = fourcc.charCodeAt(1);
      const b2 = fourcc.charCodeAt(2);
      const b3 = fourcc.charCodeAt(3);
      for (let i = 4; i + 8 <= u8.length; i++) {
        if (u8[i] === b0 && u8[i + 1] === b1 && u8[i + 2] === b2 && u8[i + 3] === b3) {
          return i;
        }
      }
      return -1;
    }

    function extractMdhdTimescale(u8) {
      const idx = findBoxOffset(u8, 'mdhd');
      if (idx === -1 || idx + 28 > u8.length) return 44100;
      const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      const ver = u8[idx + 4];
      const tsOffset = ver === 1 ? idx + 24 : idx + 16;
      if (tsOffset + 4 > u8.length) return 44100;
      const ts = view.getUint32(tsOffset);
      return ts >= 8000 && ts <= 192000 ? ts : 44100;
    }

    function extractTfdtStartSec(u8, timescale) {
      const idx = findBoxOffset(u8, 'tfdt');
      if (idx === -1 || idx + 12 > u8.length) return null;
      const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      const ver = u8[idx + 4];
      if (ver === 1) {
        if (idx + 16 > u8.length) return null;
        const hi = view.getUint32(idx + 8);
        const lo = view.getUint32(idx + 12);
        return (hi * 4294967296 + lo) / (timescale || 44100);
      }
      return view.getUint32(idx + 8) / (timescale || 44100);
    }

    function isInitSegment(u8) {
      if (u8.length < 12) return false;
      // fMP4 init (ftyp / moov)
      const tag = String.fromCharCode(u8[4], u8[5], u8[6], u8[7]);
      if (tag === 'ftyp' || tag === 'moov') return true;
      // WebM/Matroska EBML header (0x1A 0x45 0xDF 0xA3)
      if (u8[0] === 0x1a && u8[1] === 0x45 && u8[2] === 0xdf && u8[3] === 0xa3) return true;
      return false;
    }

    function extractWebmClusterSec(u8) {
      if (u8.length < 12) return null;
      // WebM Cluster starts with 0x1F 0x43 0xB6 0x75
      if (u8[0] !== 0x1f || u8[1] !== 0x43 || u8[2] !== 0xb6 || u8[3] !== 0x75) return null;
      for (let i = 4; i < Math.min(u8.length - 2, 32); i++) {
        if (u8[i] === 0xe7) {
          const sizeByte = u8[i + 1];
          const len = sizeByte & 0x7f;
          if ((sizeByte & 0x80) && len >= 1 && len <= 6 && i + 2 + len <= u8.length) {
            let ms = 0;
            for (let k = 0; k < len; k++) {
              ms = ms * 256 + u8[i + 2 + k];
            }
            return ms / 1000.0;
          }
        }
      }
      return null;
    }

    function isChunkReady(c, nowMs) {
      return Boolean(c && (c.complete || nowMs - c.lastUpdatedMs >= 350));
    }

    window.__YT_MAC_GET_MSE_AUDIO_BYTES__ = function (videoId, minStartSec, targetDurSec) {
      if (!mseState.initSegment || mseState.videoId !== videoId || !mseState.chunks.length) {
        return null;
      }
      const nowMs = Date.now();
      const ready = mseState.chunks
        .filter((c) => isChunkReady(c, nowMs))
        .sort((a, b) => a.startSec - b.startSec);
      if (!ready.length) return null;

      // Pick the first ready chunk starting at or just after minStartSec (or covering minStartSec
      // if no chunk starts at minStartSec yet and this chunk started within 4s before minStartSec)
      let firstIdx = ready.findIndex((c) => c.startSec >= minStartSec - 0.5 && c.startSec <= minStartSec + 6.0);
      if (firstIdx === -1) {
        for (let i = ready.length - 1; i >= 0; i--) {
          if (ready[i].startSec < minStartSec - 0.5 && minStartSec - ready[i].startSec <= 8.0) {
            firstIdx = i;
            break;
          }
        }
      }
      if (firstIdx === -1) return null;

      const winStart = ready[firstIdx].startSec;
      const picked = [ready[firstIdx]];
      let totalLen = mseState.initSegment.byteLength + ready[firstIdx].byteLength;

      for (let i = firstIdx + 1; i < ready.length; i++) {
        const next = ready[i];
        const prev = picked[picked.length - 1];
        if (next.startSec - prev.startSec > 14.0) break;
        if (next.startSec - winStart >= (targetDurSec || 18)) break;
        if (totalLen + next.byteLength > 2 * 1024 * 1024) break;
        picked.push(next);
        totalLen += next.byteLength;
      }

      const merged = new Uint8Array(totalLen);
      merged.set(mseState.initSegment, 0);
      let offset = mseState.initSegment.byteLength;
      for (const c of picked) {
        for (const part of c.parts) {
          merged.set(part, offset);
          offset += part.byteLength;
        }
      }

      return {
        windowStartSec: winStart,
        chunkCount: picked.length,
        bytes: merged,
      };
    };

    const hookMediaSourceProto = (Ctor) => {
      if (!Ctor || !Ctor.prototype || typeof Ctor.prototype.addSourceBuffer !== 'function') return;
      try {
        const origAddSourceBuffer = Ctor.prototype.addSourceBuffer;
        Ctor.prototype.addSourceBuffer = maskAsNative(function addSourceBuffer(mimeType) {
          const sb = origAddSourceBuffer.apply(this, arguments);
          if (!this.__ytMacHybridMs && typeof mimeType === 'string' && mseState.seenMimes.length < 8) {
            mseState.seenMimes.push(mimeType);
          }
          // CRITICAL: Ignore Fast Player's own MediaSource (ms.__ytMacHybridMs) so we ONLY tap
          // YouTube's native #movie_player authenticated audio stream (WebM/Opus OR MP4/AAC!)
          if (
            !this.__ytMacHybridMs &&
            typeof mimeType === 'string' &&
            /^audio\/(mp4|webm|aac)/i.test(mimeType) &&
            sb &&
            typeof sb.appendBuffer === 'function'
          ) {
            const origAppend = sb.appendBuffer;
            sb.appendBuffer = maskAsNative(function appendBuffer(data) {
              try {
                // Skip tapping audio chunks on live streams to avoid allocating RAM when Whisper is disabled
                if (!document.querySelector('#movie_player .ytp-live')) {
                  mseState.appendCalls++;
                  const vid = currentVideoId();
                  if (vid) {
                    if (mseState.videoId !== vid) {
                      resetMseAudioForVideo(vid);
                    }
                    const raw = data instanceof ArrayBuffer
                      ? new Uint8Array(data)
                      : ArrayBuffer.isView(data)
                        ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
                        : null;
                    if (raw && raw.byteLength > 0) {
                      const copy = raw.slice();
                      const nowMs = Date.now();
                      if (isInitSegment(copy)) {
                        if (mseState.activeChunk) {
                          mseState.activeChunk.complete = true;
                          mseState.activeChunk = null;
                        }
                        mseState.initSegment = copy;
                        mseState.timescale = extractMdhdTimescale(copy);
                      } else {
                        let startSec = extractWebmClusterSec(copy);
                        if (startSec === null) {
                          startSec = extractTfdtStartSec(copy, mseState.timescale);
                        }
                        if (startSec !== null && isFinite(startSec)) {
                          // Clean segment boundary (WebM Cluster or fMP4 moof+tfdt)
                          if (mseState.activeChunk) {
                            mseState.activeChunk.complete = true;
                            mseState.activeChunk = null;
                          }
                          const existingIdx = mseState.chunks.findIndex(
                            (c) => Math.abs(c.startSec - startSec) < 0.25
                          );
                          if (existingIdx !== -1) {
                            if (!mseState.chunks[existingIdx].complete) {
                              // Replace incomplete partial segment with fresh re-download
                              mseState.totalBytes -= mseState.chunks[existingIdx].byteLength;
                              const fresh = {
                                startSec,
                                parts: [copy],
                                byteLength: copy.byteLength,
                                complete: false,
                                lastUpdatedMs: nowMs,
                              };
                              mseState.chunks[existingIdx] = fresh;
                              mseState.activeChunk = fresh;
                              mseState.totalBytes += copy.byteLength;
                            } else {
                              // Already have this complete segment — ignore duplicate + its continuations
                              mseState.activeChunk = null;
                            }
                          } else {
                            const seg = {
                              startSec,
                              parts: [copy],
                              byteLength: copy.byteLength,
                              complete: false,
                              lastUpdatedMs: nowMs,
                            };
                            mseState.chunks.push(seg);
                            mseState.activeChunk = seg;
                            mseState.totalBytes += copy.byteLength;
                            while (mseState.totalBytes > MAX_MSE_AUDIO_BYTES && mseState.chunks.length > 4) {
                              const removed = mseState.chunks.shift();
                              if (removed === mseState.activeChunk) mseState.activeChunk = null;
                              mseState.totalBytes -= removed.byteLength;
                            }
                          }
                        } else if (mseState.activeChunk && mseState.activeChunk.byteLength < 2 * 1024 * 1024) {
                          // Lossless continuation slice of the active streaming WebM Cluster / fMP4 segment!
                          mseState.activeChunk.parts.push(copy);
                          mseState.activeChunk.byteLength += copy.byteLength;
                          mseState.activeChunk.lastUpdatedMs = nowMs;
                          mseState.totalBytes += copy.byteLength;
                        }
                      }
                    }
                  }
                }
              } catch (_) {}
              return origAppend.apply(this, arguments);
            }, origAppend);
          }
          return sb;
        }, origAddSourceBuffer);
      } catch (_) {}
    };

    if (typeof MediaSource !== 'undefined') hookMediaSourceProto(MediaSource);
    if (typeof ManagedMediaSource !== 'undefined') hookMediaSourceProto(ManagedMediaSource);
    window.__YT_MAC_MSE_DEBUG__ = function () {
      return {
        videoId: mseState.videoId,
        hasInit: Boolean(mseState.initSegment),
        timescale: mseState.timescale,
        chunks: mseState.chunks.length,
        seenMimes: mseState.seenMimes,
        appendCalls: mseState.appendCalls,
        maxSec: mseState.chunks.length
          ? Math.max(...mseState.chunks.map((c) => c.startSec))
          : -1,
      };
    };
  }

  // 4. Helper to detect active ad state (fallback if an ad slips through)
  function isAdActive() {
    const player = document.querySelector('#movie_player');
    if (!player) return false;
    if (
      player.classList.contains('ad-showing') ||
      player.classList.contains('ad-interrupting')
    ) {
      return true;
    }
    return Boolean(
      player.querySelector(
        '.ytp-ad-player-overlay, .ytp-ad-player-overlay-layout, .ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-ad-visit-advertiser-button'
      )
    );
  }

  window.__YT_MAC_IS_AD_ACTIVE__ = isAdActive;

  function triggerRealClick(el) {
    try {
      el.focus();
      const opts = { bubbles: true, cancelable: true, view: window };
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
      el.dispatchEvent(new MouseEvent('click', opts));
      el.click();
    } catch (_) {
      try {
        el.click();
      } catch (_) {}
    }
  }

  let wasMutedBeforeAd = null;

  function dismissInterruptionToasts() {
    const snackbars = document.querySelectorAll(
      'yt-ephemeral-actions, .ytEphemeralActionsHost, snackbar-view-model, .snackbarViewModelHost, .snackbarViewModelEngagementBarWrapper, tp-yt-paper-toast, yt-notification-action-renderer'
    );
    for (const el of snackbars) {
      const text = (el.textContent || '').toLowerCase();
      if (
        text.includes('experiencing interruptions') ||
        text.includes('gián đoạn') ||
        text.includes('ad blocker') ||
        text.includes('trình chặn quảng cáo')
      ) {
        trackAdEvent('interruption_detected', {
          detail: `tag=${el.tagName} class=${el.className || ''} text=${(el.textContent || '').trim().slice(0, 140)}`,
        });
        el.remove();
      }
    }
  }

  // Track silent >4s playback start delays on /watch (catches hidden anti-adblock penalties)
  let watchNavStartMs = 0;
  let watchNavVideoId = null;
  let watchPlayLogged = false;

  function checkWatchPlaybackDelay() {
    const vid = currentVideoId();
    if (window.location.pathname !== '/watch' || !vid) {
      watchNavVideoId = null;
      watchPlayLogged = false;
      return;
    }
    if (vid !== watchNavVideoId) {
      watchNavVideoId = vid;
      watchNavStartMs = performance.now();
      watchPlayLogged = false;
      return;
    }
    if (!watchPlayLogged) {
      const video = document.querySelector('video.html5-main-video');
      if (video && video.currentTime > 0.5 && !isAdActive()) {
        watchPlayLogged = true;
        const delayMs = Math.round(performance.now() - watchNavStartMs);
        if (delayMs >= 4000) {
          trackAdEvent('playback_delay', {
            delay_ms: delayMs,
            detail: `delayed_start=${delayMs}ms`,
          });
        }
      }
    }
  }

  function handleActiveAd() {
    if (!window.__YT_MAC_CONFIG__.adblockEnabled) return;

    checkWatchPlaybackDelay();

    const video = document.querySelector('video.html5-main-video');
    const adActive = isAdActive();

    if (adActive) {
      const overlayEl = document.querySelector(
        '.ytp-ad-player-overlay, .ytp-ad-player-overlay-layout, .ytp-ad-visit-advertiser-button'
      );
      trackAdEvent('ad_shown', {
        detail: `overlay=${overlayEl ? overlayEl.className : 'none'} text=${(overlayEl ? overlayEl.textContent : '').trim().slice(0, 140)}`,
      });

      if (video) {
        if (wasMutedBeforeAd === null) {
          wasMutedBeforeAd = video.muted;
        }
        video.muted = true;
        if (isFinite(video.duration) && video.duration > 0 && video.currentTime < video.duration - 0.1) {
          video.currentTime = video.duration;
        } else {
          video.playbackRate = 16;
        }
      }

      const skipSelectors = [
        '.ytp-skip-ad-button',
        'button.ytp-skip-ad-button',
        '.ytp-ad-skip-button',
        '.ytp-ad-skip-button-modern',
        '.ytp-ad-skip-button-container button',
        '.ytp-ad-skip-button-slot button',
        '[id^="skip-button"] button',
        'button[class*="skip-ad"]',
      ];
      for (const sel of skipSelectors) {
        const btn = document.querySelector(sel);
        if (btn) {
          triggerRealClick(btn);
        }
      }
    } else if (wasMutedBeforeAd !== null && video) {
      video.muted = wasMutedBeforeAd;
      if (video.playbackRate > 4) {
        video.playbackRate = 1;
      }
      wasMutedBeforeAd = null;
    }

    // Dismiss YouTube anti-adblock enforcement popup & interruption snackbar
    const enforcement = document.querySelector('ytd-enforcement-message-view-model');
    if (enforcement) {
      trackAdEvent('enforcement_popup', {
        detail: (enforcement.textContent || '').trim().slice(0, 160),
      });
      const dialog = enforcement.closest('tp-yt-paper-dialog');
      if (dialog) dialog.remove();
      const backdrop = document.querySelector('tp-yt-iron-overlay-backdrop');
      if (backdrop) backdrop.remove();
      if (video && video.paused) {
        video.play().catch(() => {});
      }
    }

    dismissInterruptionToasts();
  }

  // 5. CSS rules for hiding Sponsored cards + interruption snackbar
  function applyCosmeticStyles() {
    const adStyleId = '__yt_mac_adblock_css__';
    let adStyle = document.getElementById(adStyleId);
    if (window.__YT_MAC_CONFIG__.adblockEnabled) {
      if (!adStyle) {
        adStyle = document.createElement('style');
        adStyle.id = adStyleId;
        adStyle.textContent = `
          ytd-rich-item-renderer:has(ytd-ad-slot-renderer),
          ytd-rich-item-renderer:has(ad-slot-renderer),
          ytd-ad-slot-renderer,
          ad-slot-renderer,
          ytd-in-feed-ad-layout-renderer,
          ytd-display-ad-renderer,
          ytd-promoted-sparkles-web-renderer,
          ytd-promoted-video-renderer,
          ytd-compact-promoted-video-renderer,
          ytd-banner-promo-renderer,
          ytd-video-masthead-ad-v3-renderer,
          ytd-primetime-promo-renderer,
          ytd-statement-banner-renderer,
          yt-mealbar-promo-renderer,
          #masthead-ad,
          .ytp-ad-overlay-container,
          .ytp-ad-message-container,
          ytd-merch-shelf-renderer,
          ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"],
          yt-ephemeral-actions,
          .ytEphemeralActionsHost,
          snackbar-view-model:has(.snackbarViewModelEngagementBarWrapper),
          .snackbarViewModelEngagementBarWrapper,
          snackbar-view-model:has(a[href*="support.google.com/youtube"]),
          .snackbarViewModelHost:has(a[href*="support.google.com/youtube"]) {
            display: none !important;
          }
        `;
        (document.head || document.documentElement).appendChild(adStyle);
      }
    } else if (adStyle) {
      adStyle.remove();
    }

    const shortsStyleId = '__yt_mac_hide_shorts__';
    let shortsStyle = document.getElementById(shortsStyleId);
    if (window.__YT_MAC_CONFIG__.hideShorts) {
      if (!shortsStyle) {
        shortsStyle = document.createElement('style');
        shortsStyle.id = shortsStyleId;
        shortsStyle.textContent = `
          ytd-reel-shelf-renderer,
          ytd-rich-shelf-renderer[is-shorts],
          ytd-guide-entry-renderer a[title="Shorts"],
          ytd-mini-guide-entry-renderer[aria-label="Shorts"] {
            display: none !important;
          }
        `;
        (document.head || document.documentElement).appendChild(shortsStyle);
      }
    } else if (shortsStyle) {
      shortsStyle.remove();
    }
  }

  window.__YT_MAC_UPDATE_CONFIG__ = function (partial) {
    Object.assign(window.__YT_MAC_CONFIG__, partial);
    try {
      window.localStorage.setItem(
        '__yt_mac_cfg_override__',
        JSON.stringify({
          bootId: window.__YT_MAC_BOOT_ID__,
          config: window.__YT_MAC_CONFIG__,
        })
      );
    } catch (_) {}
    applyCosmeticStyles();
  };

  // 7. Allow YouTube Music, YouTube Kids, and YouTube Studio sidebar links to open in-app
  function isYouTubeFamilyUrl(url) {
    if (!url || typeof url !== 'string') return false;
    try {
      const u = new URL(url, window.location.href);
      const host = u.hostname.toLowerCase();
      return (
        host === 'music.youtube.com' ||
        host === 'studio.youtube.com' ||
        host === 'www.youtubekids.com' ||
        host === 'youtubekids.com' ||
        host === 'm.youtube.com' ||
        host === 'www.youtube.com' ||
        host === 'youtube.com'
      );
    } catch (_) {
      return false;
    }
  }

  const origWindowOpen = window.open;
  if (window === window.top && typeof origWindowOpen === 'function') {
    window.open = maskAsNative(function open(url, target, features) {
      // Only intercept top-level new-tab navigation to another YouTube app host (Music/Kids/Studio).
      // Never hijack named iframe targets (e.g. "chatframe" for /live_chat) or same-host URLs.
      const isNewTabTarget = !target || target === '_blank';
      if (isNewTabTarget && typeof url === 'string' && isYouTubeFamilyUrl(url)) {
        try {
          const dest = new URL(url, window.location.href);
          if (
            dest.hostname !== window.location.hostname &&
            !dest.pathname.startsWith('/live_chat')
          ) {
            window.location.href = dest.href;
            return window;
          }
        } catch (_) {}
      }
      return origWindowOpen.apply(this, arguments);
    }, origWindowOpen);
  }

  document.addEventListener(
    'click',
    (e) => {
      const anchor = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!anchor) return;
      const href = anchor.href;
      if (!href) return;
      try {
        const dest = new URL(href, window.location.href);
        if (dest.hostname !== window.location.hostname && isYouTubeFamilyUrl(href)) {
          e.preventDefault();
          e.stopPropagation();
          window.location.href = href;
          return;
        }
        // Only open genuine user-clicked external links in the system browser (never background iframes)
        if (
          e.isTrusted &&
          window === window.top &&
          (dest.protocol === 'http:' || dest.protocol === 'https:') &&
          !isYouTubeFamilyUrl(href) &&
          !dest.hostname.endsWith('google.com') &&
          anchor.target === '_blank' &&
          window.ipc &&
          typeof window.ipc.postMessage === 'function'
        ) {
          e.preventDefault();
          e.stopPropagation();
          window.ipc.postMessage(JSON.stringify({ type: 'open_external', url: dest.href }));
        }
      } catch (_) {}
    },
    true
  );

  // 8. Native-styled Back / Forward navigation buttons in UI (logo centered between Back & Forward)
  function mountNavButtons() {
    if (window !== window.top) return;
    if (document.getElementById('__yt_mac_nav_back__')) return;
    if (!document.body) return;

    if (!document.getElementById('__yt_mac_nav_styles__')) {
      const style = document.createElement('style');
      style.id = '__yt_mac_nav_styles__';
      style.textContent = `
        #__yt_mac_nav_bar__.floating {
          position: fixed;
          top: 10px;
          left: 50%;
          transform: translateX(-50%);
          z-index: 2147483001;
          display: inline-flex;
          align-items: center;
          gap: 2px;
          background: rgba(24, 24, 24, 0.85);
          backdrop-filter: blur(10px);
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 999px;
          padding: 3px 6px;
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
        }
        :fullscreen #__yt_mac_nav_bar__,
        :-webkit-full-screen #__yt_mac_nav_bar__,
        :fullscreen .__yt_mac_nav_btn__,
        :-webkit-full-screen .__yt_mac_nav_btn__ {
          display: none !important;
        }
        .__yt_mac_nav_btn__ {
          width: 34px;
          height: 34px;
          border-radius: 50%;
          border: none;
          background: transparent;
          color: var(--yt-spec-text-primary, #0f0f0f);
          cursor: pointer;
          opacity: 0.9;
          flex-shrink: 0;
          margin: 0 2px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          padding: 0;
          transition: background 0.15s ease, opacity 0.15s ease;
        }
        html[dark] .__yt_mac_nav_btn__,
        #__yt_mac_nav_bar__.floating .__yt_mac_nav_btn__ {
          color: #f1f1f1;
        }
        .__yt_mac_nav_btn__:not(:disabled):hover {
          background: rgba(128, 128, 128, 0.22);
          opacity: 1;
        }
        .__yt_mac_nav_btn__:not(:disabled):active {
          background: rgba(128, 128, 128, 0.36);
        }
        .__yt_mac_nav_btn__:disabled {
          opacity: 0.28;
          cursor: default;
          pointer-events: none;
        }
      `;
      (document.head || document.documentElement).appendChild(style);
    }

    function makeNavSvg(pathD) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('width', '19');
      svg.setAttribute('height', '19');
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('fill', 'currentColor');
      p.setAttribute('d', pathD);
      svg.appendChild(p);
      return svg;
    }

    // Track navigation stack position so Back/Forward highlight only when available
    let navIdx = window.history.length > 1 ? window.history.length - 1 : 0;
    let navMax = navIdx;
    let lastKnownUrl = window.location.href;
    let pendingStep = 0;

    function updateNavButtonStates() {
      let canBack;
      let canFwd;
      if (window.navigation && typeof window.navigation.canGoBack === 'boolean') {
        canBack = window.navigation.canGoBack;
        canFwd = window.navigation.canGoForward;
      } else {
        canBack = navIdx > 0;
        canFwd = navIdx < navMax;
      }
      backBtn.disabled = !canBack;
      fwdBtn.disabled = !canFwd;
    }

    const backBtn = document.createElement('button');
    backBtn.id = '__yt_mac_nav_back__';
    backBtn.className = '__yt_mac_nav_btn__';
    backBtn.title = 'Back';
    backBtn.appendChild(makeNavSvg('M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z'));
    backBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (backBtn.disabled) return;
      pendingStep = -1;
      navIdx = Math.max(0, navIdx - 1);
      updateNavButtonStates();
      window.history.back();
    });

    const fwdBtn = document.createElement('button');
    fwdBtn.id = '__yt_mac_nav_fwd__';
    fwdBtn.className = '__yt_mac_nav_btn__';
    fwdBtn.title = 'Forward';
    fwdBtn.appendChild(makeNavSvg('M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z'));
    fwdBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (fwdBtn.disabled) return;
      pendingStep = 1;
      navIdx = Math.min(navMax, navIdx + 1);
      updateNavButtonStates();
      window.history.forward();
    });

    if (!window.__YT_MAC_HIST_HOOKED__) {
      window.__YT_MAC_HIST_HOOKED__ = true;
      const origPushState = window.history.pushState;
      window.history.pushState = maskAsNative(function pushState() {
        const res = origPushState.apply(this, arguments);
        if (window.location.href !== lastKnownUrl) {
          lastKnownUrl = window.location.href;
          navIdx += 1;
          navMax = navIdx;
        }
        updateNavButtonStates();
        return res;
      }, origPushState);

      window.addEventListener('popstate', () => {
        if (pendingStep === 0) {
          if (navIdx > 0) navIdx -= 1;
        }
        pendingStep = 0;
        lastKnownUrl = window.location.href;
        updateNavButtonStates();
      });

      window.addEventListener('yt-navigate-finish', () => {
        lastKnownUrl = window.location.href;
        updateNavButtonStates();
      });
    }

    updateNavButtonStates();

    // 1. Main YouTube desktop: [←] [YouTube Logo] [→] inside top masthead
    const mastheadStart = document.querySelector('ytd-masthead #start');
    const ytMusicLeft = document.querySelector('ytmusic-nav-bar .left-content');

    if (mastheadStart && window.location.hostname === 'www.youtube.com') {
      const logo = mastheadStart.querySelector('ytd-topbar-logo-renderer, #logo');
      if (logo) {
        mastheadStart.insertBefore(backBtn, logo);
        mastheadStart.insertBefore(fwdBtn, logo.nextSibling);
      } else {
        mastheadStart.append(backBtn, fwdBtn);
      }
    } else if (ytMusicLeft && window.location.hostname === 'music.youtube.com') {
      // 2. YouTube Music: mount inline in top nav bar so bottom player controls are never covered
      const homeBtn = document.createElement('button');
      homeBtn.className = '__yt_mac_nav_btn__';
      homeBtn.style.color = '#f1f1f1';
      homeBtn.title = 'YouTube Home';
      homeBtn.appendChild(makeNavSvg('M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z'));
      homeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        window.location.href = 'https://www.youtube.com';
      });
      backBtn.style.color = '#f1f1f1';
      fwdBtn.style.color = '#f1f1f1';

      const logoLink = ytMusicLeft.querySelector('a.yt-simple-endpoint, a');
      if (logoLink) {
        ytMusicLeft.insertBefore(backBtn, logoLink);
        ytMusicLeft.insertBefore(fwdBtn, logoLink.nextSibling);
        ytMusicLeft.insertBefore(homeBtn, fwdBtn.nextSibling);
      } else {
        ytMusicLeft.append(backBtn, homeBtn, fwdBtn);
      }
    } else if (window.location.hostname !== 'www.youtube.com' && window.location.hostname !== 'music.youtube.com') {
      // 3. YouTube Kids / other sites: top-center floating pill (never overlaps bottom player controls)
      const bar = document.createElement('div');
      bar.id = '__yt_mac_nav_bar__';
      bar.classList.add('floating');
      const homeBtn = document.createElement('button');
      homeBtn.className = '__yt_mac_nav_btn__';
      homeBtn.title = 'YouTube Home';
      homeBtn.appendChild(makeNavSvg('M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z'));
      homeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        window.location.href = 'https://www.youtube.com';
      });
      bar.append(backBtn, homeBtn, fwdBtn);
      document.body.appendChild(bar);
    }
  }

  // 9. Native Player Bar: Loop & PiP buttons (when supported) + restore minimized window on PiP expand
  const pipBoundVideos = new WeakSet();

  function isPipSupported(video) {
    if (document.pictureInPictureEnabled && video && typeof video.requestPictureInPicture === 'function') {
      return true;
    }
    if (video && typeof video.webkitSupportsPresentationMode === 'function') {
      try {
        return Boolean(video.webkitSupportsPresentationMode('picture-in-picture'));
      } catch (_) {}
    }
    return false;
  }

  function isVideoInPip(video) {
    if (document.pictureInPictureElement && (!video || document.pictureInPictureElement === video)) {
      return true;
    }
    if (video && video.webkitPresentationMode === 'picture-in-picture') {
      return true;
    }
    return false;
  }

  function notifyPipState(active) {
    if (window.ipc && typeof window.ipc.postMessage === 'function') {
      try {
        window.ipc.postMessage(JSON.stringify({ type: 'pip_state', active: Boolean(active) }));
      } catch (_) {}
    }
  }

  function notifyRestoreWindow() {
    if (window.ipc && typeof window.ipc.postMessage === 'function') {
      try {
        window.ipc.postMessage(JSON.stringify({ type: 'restore_window' }));
      } catch (_) {}
    }
  }

  function bindPipRestore(video) {
    if (!video || pipBoundVideos.has(video)) return;
    pipBoundVideos.add(video);

    video.addEventListener('enterpictureinpicture', () => {
      notifyPipState(true);
    });

    video.addEventListener('leavepictureinpicture', () => {
      notifyPipState(false);
      // Clicking Close (X) on PiP pauses the video; clicking Expand/Return keeps it playing.
      // Only un-minimize the app on Expand, never on Close.
      setTimeout(() => {
        if (!video.paused) notifyRestoreWindow();
      }, 60);
    });

    let wasWebkitPip = false;
    video.addEventListener('webkitpresentationmodechanged', () => {
      const mode = video.webkitPresentationMode;
      if (mode === 'picture-in-picture') {
        wasWebkitPip = true;
        notifyPipState(true);
      } else if (wasWebkitPip) {
        wasWebkitPip = false;
        notifyPipState(false);
        setTimeout(() => {
          if (!video.paused) notifyRestoreWindow();
        }, 60);
      }
    });
  }

  function mountPlayerBarButtons() {
    if (window !== window.top) return;
    if (window.location.hostname !== 'www.youtube.com') return;

    const video = document.querySelector('#movie_player video.html5-main-video');
    if (video) bindPipRestore(video);

    const rightControls = document.querySelector('#movie_player .ytp-right-controls');
    if (!rightControls || !video) return;

    if (!document.getElementById('__yt_mac_player_btns_css__')) {
      const style = document.createElement('style');
      style.id = '__yt_mac_player_btns_css__';
      style.textContent = `
        .__yt_mac_ytp_btn__ {
          position: relative;
          display: inline-flex !important;
          align-items: center;
          justify-content: center;
          vertical-align: top;
        }
        .__yt_mac_ytp_btn__ svg {
          width: 24px;
          height: 24px;
          pointer-events: none;
        }
        .__yt_mac_ytp_btn__.ytp-btn-active svg path {
          fill: #ff2b2b !important;
        }
        .__yt_mac_ytp_btn__.ytp-btn-active::after {
          content: "";
          position: absolute;
          left: 12px;
          right: 12px;
          bottom: 6px;
          height: 3px;
          border-radius: 2px;
          background: #ff2b2b;
        }
      `;
      (document.head || document.documentElement).appendChild(style);
    }

    function makeYtpSvg(pathD) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('fill', '#fff');
      p.setAttribute('d', pathD);
      svg.appendChild(p);
      return svg;
    }

    const insertBeforeEl =
      rightControls.querySelector('.ytp-miniplayer-button') ||
      rightControls.querySelector('.ytp-size-button') ||
      rightControls.querySelector('.ytp-fullscreen-button') ||
      null;
    const targetParent = (insertBeforeEl && insertBeforeEl.parentNode) || rightControls;

    // Loop button
    let loopBtn = document.getElementById('__yt_mac_loop_btn__');
    if (!loopBtn) {
      loopBtn = document.createElement('button');
      loopBtn.id = '__yt_mac_loop_btn__';
      loopBtn.className = 'ytp-button __yt_mac_ytp_btn__';
      loopBtn.title = 'Loop video';
      loopBtn.setAttribute('aria-label', 'Loop video');
      loopBtn.appendChild(
        makeYtpSvg('M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z')
      );
      loopBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const v = document.querySelector('#movie_player video.html5-main-video');
        if (!v) return;
        v.loop = !v.loop;
        loopBtn.classList.toggle('ytp-btn-active', v.loop);
        loopBtn.setAttribute('aria-pressed', String(v.loop));
      });
      targetParent.insertBefore(loopBtn, insertBeforeEl);
    }
    const isLive = Boolean(document.querySelector('#movie_player .ytp-live'));
    loopBtn.style.display = isLive ? 'none' : '';
    const isLooping = Boolean(video.loop);
    loopBtn.classList.toggle('ytp-btn-active', isLooping);
    loopBtn.setAttribute('aria-pressed', String(isLooping));
    loopBtn.title = isLooping ? 'Loop: ON' : 'Loop: OFF';

    // PiP button (only shown when current browser/WebView supports PiP)
    let pipBtn = document.getElementById('__yt_mac_pip_btn__');
    if (isPipSupported(video)) {
      if (!pipBtn) {
        pipBtn = document.createElement('button');
        pipBtn.id = '__yt_mac_pip_btn__';
        pipBtn.className = 'ytp-button __yt_mac_ytp_btn__';
        pipBtn.title = 'Picture-in-Picture';
        pipBtn.setAttribute('aria-label', 'Picture-in-Picture');
        pipBtn.appendChild(
          makeYtpSvg(
            'M19 11h-8v6h8v-6zm4 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05z'
          )
        );
        pipBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const v = document.querySelector('#movie_player video.html5-main-video');
          if (!v) return;
          if (document.pictureInPictureElement) {
            document.exitPictureInPicture().catch(() => {});
          } else if (v.webkitPresentationMode === 'picture-in-picture' && v.webkitSetPresentationMode) {
            v.webkitSetPresentationMode('inline');
          } else if (typeof v.requestPictureInPicture === 'function') {
            v.requestPictureInPicture().catch(() => {
              if (typeof v.webkitSetPresentationMode === 'function') {
                try { v.webkitSetPresentationMode('picture-in-picture'); } catch (_) {}
              }
            });
          } else if (typeof v.webkitSetPresentationMode === 'function') {
            try { v.webkitSetPresentationMode('picture-in-picture'); } catch (_) {}
          }
        });
        targetParent.insertBefore(pipBtn, insertBeforeEl);
      }
      const inPip = isVideoInPip(video);
      pipBtn.classList.toggle('ytp-btn-active', inPip);
      pipBtn.setAttribute('aria-pressed', String(inPip));
    } else if (pipBtn) {
      pipBtn.remove();
    }
  }

  function startObserver() {
    applyCosmeticStyles();
    mountNavButtons();
    mountPlayerBarButtons();
    const observer = new MutationObserver(() => {
      handleActiveAd();
      mountNavButtons();
      mountPlayerBarButtons();
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });
    setInterval(() => {
      handleActiveAd();
      mountNavButtons();
      mountPlayerBarButtons();
    }, 250);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  } else {
    startObserver();
  }
})();
