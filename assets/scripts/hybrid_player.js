(function () {
  'use strict';

  if (window !== window.top) return;
  if (window.location.hostname !== 'www.youtube.com') return;

  if (window.__YT_MAC_HYBRID_LOADED__) return;
  window.__YT_MAC_HYBRID_LOADED__ = true;

  let activeVideoId = null;
  let activeStream = null;
  let activeDestroyFn = null;
  let fallbackTimer = null;
  let activeLockTimer = null;
  let activeCrossfadeRaf = null;
  let nativeMutedForWarmup = false;
  let handedOffVideoId = null;
  let savedVolume = 1.0;
  let savedMuted = false;

  const ICON_PATHS = {
    play: 'M12,26 18.5,22 18.5,14 12,10 z M18.5,22 25,18 25,18 18.5,14 z',
    pause: 'M12,26 16,26 16,10 12,10 z M21,26 25,26 25,10 21,10 z',
    volume: 'M8,21 L12,21 L17,26 L17,10 L12,15 L8,15 L8,21 Z M19,14 L19,22 C20.48,21.32 21.5,19.77 21.5,18 C21.5,16.26 20.48,14.74 19,14 Z M19,11.29 C21.89,12.15 24,14.83 24,18 C24,21.17 21.89,23.85 19,24.71 L19,26.77 C23.01,25.86 26,22.28 26,18 C26,13.72 23.01,10.14 19,9.23 L19,11.29 Z',
    muted: 'M21.48,17.98 C21.48,16.24 20.46,14.72 19,13.98 L19,16.19 L21.45,18.64 C21.47,18.42 21.48,18.2 21.48,17.98 Z M24,17.98 C24,18.92 23.8,19.8 23.46,20.62 L24.97,22.13 C25.63,20.89 26,19.48 26,17.98 C26,13.7 23.01,10.12 19,9.21 L19,11.27 C21.89,12.13 24,14.81 24,17.98 Z M9.27,9 L8,10.27 L12.73,15 L8,15 L8,21 L12,21 L17,26 L17,19.27 L21.25,23.52 C20.58,24.04 19.83,24.45 19,24.7 L19,26.76 C20.38,26.45 21.63,25.81 22.69,24.95 L24.73,27 L26,25.73 L17,16.73 L9.27,9 Z M17,10 L14.91,12.09 L17,14.18 L17,10 Z',
    settings: 'm 23.94,18.78 c .03,-0.25 .05,-0.51 .05,-0.78 0,-0.27 -0.02,-0.52 -0.05,-0.78 l 1.68,-1.32 c .15,-0.12 .19,-0.33 .09,-0.51 l -1.6,-2.76 c -0.09,-0.17 -0.31,-0.24 -0.48,-0.17 l -1.99,.8 c -0.41,-0.32 -0.86,-0.58 -1.35,-0.78 l -0.30,-2.12 c -0.02,-0.19 -0.19,-0.33 -0.39,-0.33 l -3.2,0 c -0.2,0 -0.36,.14 -0.39,.33 l -0.30,2.12 c -0.48,.2 -0.93,.47 -1.35,.78 l -1.99,-0.8 c -0.18,-0.07 -0.39,0 -0.48,.17 l -1.6,2.76 c -0.10,.17 -0.05,.39 .09,.51 l 1.68,1.32 c -0.03,.25 -0.05,.52 -0.05,.78 0,.26 .02,.52 .05,.78 l -1.68,1.32 c -0.15,.12 -0.19,.33 -0.09,.51 l 1.6,2.76 c .09,.17 .31,.24 .48,.17 l 1.99,-0.8 c .41,.32 .86,.58 1.35,.78 l .30,2.12 c .02,.19 .19,.33 .39,.33 l 3.2,0 c .2,0 .36,-0.14 .39,-0.33 l .30,-2.12 c .48,-0.2 .93,-0.47 1.35,-0.78 l 1.99,.8 c .18,.07 .39,0 .48,-0.17 l 1.6,-2.76 c .09,-0.17 .05,-0.39 -0.09,-0.51 l -1.68,-1.32 0,0 z m -5.94,2.01 c -1.54,0 -2.8,-1.25 -2.8,-2.8 0,-1.54 1.25,-2.8 2.8,-2.8 1.54,0 2.8,1.25 2.8,2.8 0,1.54 -1.25,2.8 -2.8,2.8 l 0,0 z',
    subtitles: 'M11,11 C9.89,11 9,11.9 9,13 L9,23 C9,24.1 9.89,25 11,25 L25,25 C26.1,25 27,24.1 27,23 L27,13 C27,11.9 26.1,11 25,11 L11,11 Z M17,17 L15.5,17 L15.5,16.5 L13.5,16.5 L13.5,19.5 L15.5,19.5 L15.5,19 L17,19 L17,20 C17,20.55 16.55,21 16,21 L13,21 C12.45,21 12,20.55 12,20 L12,16 C12,15.45 12.45,15 13,15 L16,15 C16.55,15 17,15.45 17,16 L17,17 Z M24,17 L22.5,17 L22.5,16.5 L20.5,16.5 L20.5,19.5 L22.5,19.5 L22.5,19 L24,19 L24,20 C24,20.55 23.55,21 23,21 L20,21 C19.45,21 19,20.55 19,20 L19,16 C19,15.45 19.45,15 20,15 L23,15 C23.55,15 24,15.45 24,16 L24,17 Z',
    theater: 'M28,11 L8,11 L8,25 L28,25 L28,11 Z M26,23 L10,23 L10,13 L26,13 L26,23 Z',
    loop: 'M12,13 L22,13 L22,16 L26,12 L22,8 L22,11 L10,11 L10,17 L12,17 L12,13 Z M24,23 L14,23 L14,20 L10,24 L14,28 L14,25 L26,25 L26,19 L24,19 L24,23 Z',
    pip: 'M25,17 L17,17 L17,23 L25,23 L25,17 L25,17 Z M29,25 L29,10.98 C29,9.88 28.1,9 27,9 L9,9 C7.9,9 7,9.88 7,10.98 L7,25 C7,26.1 7.9,27 9,27 L27,27 C28.1,27 29,26.1 29,25 L29,25 Z M27,25.02 L9,25.02 L9,10.97 L27,10.97 L27,25.02 L27,25.02 Z',
    fullscreen: 'm 10,16 2,0 0,-4 4,0 0,-2 L 10,10 l 0,6 0,0 z M 20,10 l 0,2 4,0 0,4 2,0 L 26,10 l -6,0 0,0 z M 24,24 l -4,0 0,2 L 26,26 l 0,-6 -2,0 0,4 0,0 z M 12,20 l -2,0 0,6 6,0 0,-2 -4,0 0,-4 0,0 z',
  };

  function setBtnIcon(btn, iconName) {
    while (btn.firstChild) btn.removeChild(btn.firstChild);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 36 36');
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '100%');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('fill', '#fff');
    path.setAttribute('d', ICON_PATHS[iconName] || '');
    svg.appendChild(path);
    btn.appendChild(svg);
  }

  function getWatchVideoId() {
    try {
      const u = new URL(window.location.href);
      if (u.pathname === '/watch') return u.searchParams.get('v');
    } catch (_) {}
    return null;
  }

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    const s = Math.floor(sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (n) => (n < 10 ? '0' + n : '' + n);
    return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
  }

  // Keep native player silently warming up in the background (muted, NOT paused)
  function keepNativeMutedWarmup() {
    if (!nativeMutedForWarmup) return;
    const nativeVideo = document.querySelector('#movie_player video.html5-main-video');
    if (nativeVideo && !nativeVideo.muted) {
      nativeVideo.muted = true;
    }
  }

  function destroyHybridOverlay() {
    if (fallbackTimer) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    if (activeLockTimer) {
      clearInterval(activeLockTimer);
      activeLockTimer = null;
    }
    if (activeCrossfadeRaf) {
      cancelAnimationFrame(activeCrossfadeRaf);
      activeCrossfadeRaf = null;
    }
    if (activeDestroyFn) {
      try {
        activeDestroyFn();
      } catch (_) {}
      activeDestroyFn = null;
    }
    window.__YT_MAC_HYBRID_SEEK__ = null;
    const existing = document.getElementById('__yt_mac_hybrid_root__');
    if (existing) existing.remove();
    activeStream = null;
    handoffInProgress = false;
  }

  // Seamless phase-locked handoff with 180ms equal-power audio crossfade (zero audio break/pop)
  let handoffInProgress = false;

  function handoffToNative(reason, isErrorFallback) {
    if (handoffInProgress && !isErrorFallback) return;
    handoffInProgress = true;

    const hybridVideo = document.getElementById('__yt_mac_hybrid_video__');
    const targetRate = hybridVideo ? hybridVideo.playbackRate : 1;
    const targetVol = hybridVideo ? hybridVideo.volume : savedVolume;
    const targetMuted = hybridVideo ? hybridVideo.muted : savedMuted;
    const targetLoop = hybridVideo ? hybridVideo.loop : false;
    const wasPaused = hybridVideo ? hybridVideo.paused : false;

    handedOffVideoId = activeVideoId;
    nativeMutedForWarmup = false;

    const nativePlayer = document.getElementById('movie_player');
    const nativeVideo = document.querySelector('#movie_player video.html5-main-video');
    const root = document.getElementById('__yt_mac_hybrid_root__');

    const immediateFinish = () => {
      handoffInProgress = false;
      if (nativeVideo) {
        try {
          nativeVideo.volume = targetVol;
          nativeVideo.playbackRate = targetRate;
          nativeVideo.muted = targetMuted;
          nativeVideo.loop = targetLoop;
          if (wasPaused) {
            if (nativePlayer && typeof nativePlayer.pauseVideo === 'function') {
              nativePlayer.pauseVideo();
            } else {
              nativeVideo.pause();
            }
          } else if (nativePlayer && typeof nativePlayer.playVideo === 'function') {
            nativePlayer.playVideo();
          } else {
            nativeVideo.play().catch(() => {});
          }
        } catch (_) {}
      }
      destroyHybridOverlay();
    };

    if (isErrorFallback && reason && window.ipc) {
      try {
        window.ipc.postMessage(
          JSON.stringify({
            type: 'ad_event',
            event_type: 'hybrid_fallback',
            video_id: activeVideoId,
            url: window.location.href,
            detail: reason,
          })
        );
      } catch (_) {}
    }

    // For error fallbacks, paused videos, or missing elements: safe seek + swap.
    // CRITICAL: Never set nativeVideo.currentTime directly while readyState < 2,
    // as mutating <video>.currentTime before YouTube's MSE initializes deadlocks
    // #movie_player in buffering-mode ("If playback doesn't begin shortly...").
    if (isErrorFallback || wasPaused || !hybridVideo || !nativeVideo || !root) {
      const resumeAt = hybridVideo && isFinite(hybridVideo.currentTime) ? hybridVideo.currentTime : 0;
      if (nativeVideo && resumeAt > 0.3) {
        try {
          if (nativeVideo.readyState >= 2) {
            if (nativePlayer && typeof nativePlayer.seekTo === 'function') {
              nativePlayer.seekTo(resumeAt, true);
            } else {
              nativeVideo.currentTime = resumeAt;
            }
          } else if (nativePlayer && typeof nativePlayer.seekTo === 'function') {
            const onReady = () => {
              try {
                nativePlayer.seekTo(resumeAt, true);
              } catch (_) {}
            };
            nativeVideo.addEventListener('loadeddata', onReady, { once: true });
          }
        } catch (_) {}
      }
      immediateFinish();
      return;
    }

    // Phase-locked crossfade handoff while hybridVideo continues playing uninterrupted
    const startCrossfade = () => {
      const durationMs = 180;
      const t0 = performance.now();
      nativeVideo.playbackRate = targetRate;
      nativeVideo.muted = targetMuted;
      nativeVideo.volume = 0;

      const step = (now) => {
        const p = Math.min(1, (now - t0) / durationMs);
        // Equal-power cos/sin curve keeps perceived loudness completely flat during transition
        const fadeOut = Math.cos(p * Math.PI * 0.5);
        const fadeIn = Math.sin(p * Math.PI * 0.5);
        try {
          hybridVideo.volume = Math.max(0, Math.min(1, targetVol * fadeOut));
          nativeVideo.volume = Math.max(0, Math.min(1, targetVol * fadeIn));
          root.style.opacity = String(1 - p);
        } catch (_) {}

        if (p < 1) {
          activeCrossfadeRaf = requestAnimationFrame(step);
        } else {
          activeCrossfadeRaf = null;
          handoffInProgress = false;
          try {
            nativeVideo.volume = targetVol;
            nativeVideo.muted = targetMuted;
            nativeVideo.loop = targetLoop;
          } catch (_) {}
          destroyHybridOverlay();
        }
      };
      activeCrossfadeRaf = requestAnimationFrame(step);
    };

    try {
      // Pre-warm CoreAudio/WebView audio pipeline at volume 0 before crossfading
      nativeVideo.volume = 0;
      nativeVideo.muted = targetMuted;
      nativeVideo.playbackRate = targetRate;

      // Aim slightly ahead to absorb seek decode latency, then phase-lock before crossfading
      const seekTarget = hybridVideo.currentTime + 0.18;
      if (nativePlayer && typeof nativePlayer.seekTo === 'function') {
        nativePlayer.seekTo(seekTarget, true);
      } else {
        nativeVideo.currentTime = seekTarget;
      }
      nativeVideo.play().catch(() => {});

      let checks = 0;
      if (activeLockTimer) clearInterval(activeLockTimer);
      activeLockTimer = setInterval(() => {
        checks++;
        if (!document.getElementById('__yt_mac_hybrid_video__')) {
          clearInterval(activeLockTimer);
          activeLockTimer = null;
          handoffInProgress = false;
          return;
        }
        const diff = nativeVideo.currentTime - hybridVideo.currentTime;
        // Gently nudge native playbackRate to lock phase within 45ms without a second seek
        if (nativeVideo.readyState >= 3 && !nativeVideo.paused) {
          if (Math.abs(diff) <= 0.045 || checks >= 24) {
            clearInterval(activeLockTimer);
            activeLockTimer = null;
            nativeVideo.playbackRate = targetRate;
            startCrossfade();
            return;
          }
          if (diff > 0.045 && diff < 0.8) {
            nativeVideo.playbackRate = Math.max(0.85, targetRate - 0.12);
          } else if (diff < -0.045 && diff > -0.8) {
            nativeVideo.playbackRate = Math.min(1.15, targetRate + 0.12);
          } else if (checks === 6) {
            nativeVideo.currentTime = hybridVideo.currentTime + 0.08;
          }
        }
        if (checks >= 35) {
          clearInterval(activeLockTimer);
          activeLockTimer = null;
          immediateFinish();
        }
      }, 40);
    } catch (_) {
      immediateFinish();
    }
  }

  function parseSidx(buffer, indexEndByte) {
    const view = new DataView(buffer);
    if (view.byteLength < 32) return [];
    const version = view.getUint8(8);
    const timescale = view.getUint32(16);
    if (!timescale) return [];

    let earliestTime;
    let firstOffset;
    let refCount;
    let pos;
    if (version === 0) {
      earliestTime = view.getUint32(20);
      firstOffset = view.getUint32(24);
      refCount = view.getUint16(30);
      pos = 32;
    } else {
      earliestTime = Number(view.getBigUint64(20));
      firstOffset = Number(view.getBigUint64(28));
      refCount = view.getUint16(38);
      pos = 40;
    }

    const segments = [];
    let byteCursor = indexEndByte + 1 + firstOffset;
    let timeCursor = earliestTime;

    for (let i = 0; i < refCount; i++) {
      if (pos + 12 > view.byteLength) break;
      const size = view.getUint32(pos) & 0x7fffffff;
      const dur = view.getUint32(pos + 4);
      pos += 12;

      const startSec = timeCursor / timescale;
      const endSec = (timeCursor + dur) / timescale;
      segments.push({
        startSec,
        endSec,
        byteStart: byteCursor,
        byteEnd: byteCursor + size - 1,
      });
      byteCursor += size;
      timeCursor += dur;
    }
    return segments;
  }

  let nextChunkReqId = 1;
  const pendingChunkReqs = new Map();

  window.__YT_MAC_HYBRID_CHUNK__ = function (reqId, b64) {
    const entry = pendingChunkReqs.get(reqId);
    if (!entry) return;
    pendingChunkReqs.delete(reqId);
    if (!b64) {
      entry.reject(new Error('chunk_fetch_failed'));
      return;
    }
    try {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      entry.resolve(bytes.buffer);
    } catch (e) {
      entry.reject(e);
    }
  };

  function fetchRange(streamId, start, end, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
        return;
      }
      const reqId = nextChunkReqId++;
      pendingChunkReqs.set(reqId, { resolve, reject });
      if (signal) {
        signal.addEventListener(
          'abort',
          () => {
            if (pendingChunkReqs.delete(reqId)) {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            }
          },
          { once: true }
        );
      }
      window.ipc.postMessage(
        JSON.stringify({
          type: 'hybrid_chunk',
          req_id: reqId,
          stream_id: String(streamId),
          start,
          end,
        })
      );
    });
  }

  function appendToBuffer(sb, data) {
    return new Promise((resolve, reject) => {
      if (sb.updating) {
        sb.addEventListener(
          'updateend',
          () => appendToBuffer(sb, data).then(resolve, reject),
          { once: true }
        );
        return;
      }
      const onEnd = () => {
        sb.removeEventListener('error', onErr);
        resolve();
      };
      const onErr = (e) => {
        sb.removeEventListener('updateend', onEnd);
        reject(e);
      };
      sb.addEventListener('updateend', onEnd, { once: true });
      sb.addEventListener('error', onErr, { once: true });
      try {
        sb.appendBuffer(data);
      } catch (err) {
        sb.removeEventListener('updateend', onEnd);
        sb.removeEventListener('error', onErr);
        reject(err);
      }
    });
  }

  function ensureStyles() {
    if (document.getElementById('__yt_mac_hybrid_styles__')) return;
    const style = document.createElement('style');
    style.id = '__yt_mac_hybrid_styles__';
    style.textContent = `
      #__yt_mac_hybrid_root__ {
        position: absolute;
        inset: 0;
        z-index: 2147483000 !important;
        background: #000;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        user-select: none;
        transition: opacity 0.12s ease;
        font-family: "YouTube Noto", Roboto, Arial, Helvetica, sans-serif;
      }
      /* Hide YouTube chrome/watermarks/spinners while Fast Player is active,
         but keep .html5-video-container visible underneath so crossfade dissolves
         directly onto the live native video frame with ZERO black flash! */
      #movie_player:has(#__yt_mac_hybrid_root__) > :not(#__yt_mac_hybrid_root__):not(.html5-video-container):not(#__yt_mac_vietsub_overlay__):not(#__yt_mac_origsub_overlay__):not(#__yt_mac_vietsub_popup__) {
        visibility: hidden !important;
        opacity: 0 !important;
        pointer-events: none !important;
      }
      #__yt_mac_hybrid_root__ video {
        width: 100%;
        height: 100%;
        object-fit: contain;
        background: #000;
        cursor: pointer;
      }
      #__yt_mac_hybrid_controls__ {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        padding: 36px 12px 4px;
        background: linear-gradient(to top, rgba(0, 0, 0, 0.72) 0%, rgba(0, 0, 0, 0.35) 55%, transparent 100%);
        color: #eee;
        display: flex;
        flex-direction: column;
        transition: opacity 0.25s cubic-bezier(0, 0, 0.2, 1);
      }
      #__yt_mac_hybrid_root__.controls-hidden #__yt_mac_hybrid_controls__ {
        opacity: 0;
        pointer-events: none;
      }
      .__yt_mac_progress_wrap__ {
        position: relative;
        height: 16px;
        display: flex;
        align-items: center;
        cursor: pointer;
        margin-bottom: 2px;
      }
      .__yt_mac_progress_bg__ {
        position: relative;
        width: 100%;
        height: 3px;
        background: rgba(255, 255, 255, 0.2);
        transition: height 0.1s ease;
      }
      .__yt_mac_progress_wrap__:hover .__yt_mac_progress_bg__ {
        height: 5px;
      }
      .__yt_mac_progress_buf__ {
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        background: rgba(255, 255, 255, 0.4);
        width: 0%;
      }
      .__yt_mac_progress_cur__ {
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        background: #f00;
        width: 0%;
      }
      .__yt_mac_scrubber__ {
        position: absolute;
        right: -6px;
        top: 50%;
        width: 13px;
        height: 13px;
        border-radius: 50%;
        background: #f00;
        transform: translateY(-50%) scale(0);
        transition: transform 0.1s ease;
      }
      .__yt_mac_progress_wrap__:hover .__yt_mac_scrubber__ {
        transform: translateY(-50%) scale(1);
      }
      .__yt_mac_row__ {
        display: flex;
        align-items: center;
        justify-content: space-between;
        height: 44px;
      }
      .__yt_mac_group__ {
        display: flex;
        align-items: center;
        height: 100%;
      }
      .__yt_mac_icon_btn__ {
        width: 40px;
        height: 40px;
        padding: 2px;
        background: transparent;
        border: none;
        cursor: pointer;
        opacity: 0.9;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: opacity 0.1s ease;
      }
      .__yt_mac_icon_btn__:hover {
        opacity: 1;
      }
      .__yt_mac_icon_btn__.cc-active {
        position: relative;
        opacity: 1;
      }
      .__yt_mac_icon_btn__.loop-active svg path {
        fill: #ff2b2b !important;
      }
      .__yt_mac_icon_btn__.cc-active::after {
        content: "";
        position: absolute;
        left: 9px;
        right: 9px;
        bottom: 6px;
        height: 3px;
        border-radius: 2px;
        background: #ff2b2b;
      }
      #__yt_mac_captions__ {
        position: absolute;
        left: 50%;
        bottom: 64px;
        transform: translateX(-50%);
        max-width: 82%;
        text-align: center;
        pointer-events: none;
        z-index: 5;
        display: none;
      }
      #__yt_mac_captions__ span {
        display: inline-block;
        background: rgba(8, 8, 8, 0.78);
        color: #fff;
        font-size: 18px;
        line-height: 1.35;
        padding: 3px 10px;
        border-radius: 4px;
        white-space: pre-wrap;
      }
      .__yt_mac_vol_wrap__ {
        display: flex;
        align-items: center;
      }
      .__yt_mac_vol__ {
        width: 52px;
        height: 3px;
        accent-color: #fff;
        cursor: pointer;
        margin-right: 10px;
      }
      .__yt_mac_time__ {
        font-size: 13px;
        color: #ddd;
        letter-spacing: 0.2px;
        padding: 0 6px;
        white-space: nowrap;
      }
      .__yt_mac_settings_menu__ {
        position: absolute;
        right: 12px;
        bottom: 54px;
        width: 220px;
        background: rgba(28, 28, 28, 0.92);
        backdrop-filter: blur(8px);
        border-radius: 12px;
        padding: 8px 0;
        color: #eee;
        font-size: 13px;
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.55);
        display: none;
        z-index: 10;
      }
      .__yt_mac_settings_menu__.open {
        display: block;
      }
      .__yt_mac_menu_row__ {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 14px;
      }
      .__yt_mac_menu_row__:hover {
        background: rgba(255, 255, 255, 0.1);
      }
      .__yt_mac_menu_select__ {
        background: transparent;
        color: #fff;
        border: none;
        font-size: 13px;
        cursor: pointer;
        text-align: right;
        outline: none;
      }
      .__yt_mac_menu_select__ option {
        background: #212121;
        color: #fff;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function mountHybridPlayer(stream) {
    if (typeof MediaSource === 'undefined') {
      handoffToNative('no_mediasource', true);
      return;
    }

    ensureStyles();
    destroyHybridOverlay();

    const host =
      document.querySelector('#movie_player') ||
      document.querySelector('#player-container-inner') ||
      document.querySelector('ytd-player');
    if (!host) {
      handoffToNative('no_player_host', true);
      return;
    }

    const supportedVideos = stream.video_tracks.filter((t) =>
      MediaSource.isTypeSupported(t.mime_type)
    );
    if (!supportedVideos.length || !MediaSource.isTypeSupported(stream.audio_track.mime_type)) {
      handoffToNative('mse_codec_unsupported', true);
      return;
    }

    activeStream = stream;
    nativeMutedForWarmup = true;
    keepNativeMutedWarmup();

    let selectedTrack =
      supportedVideos.find((t) => t.height <= 1080) || supportedVideos[0];

    const abortCtrl = new AbortController();
    let destroyed = false;
    let hideControlsTimer = null;
    let pumpTimer = null;
    let objectUrl = null;

    const root = document.createElement('div');
    root.id = '__yt_mac_hybrid_root__';

    const video = document.createElement('video');
    video.id = '__yt_mac_hybrid_video__';
    video.playsInline = true;
    video.volume = savedVolume;
    video.muted = savedMuted;

    const controls = document.createElement('div');
    controls.id = '__yt_mac_hybrid_controls__';

    const progressWrap = document.createElement('div');
    progressWrap.className = '__yt_mac_progress_wrap__';
    const progressBg = document.createElement('div');
    progressBg.className = '__yt_mac_progress_bg__';
    const progressBuf = document.createElement('div');
    progressBuf.className = '__yt_mac_progress_buf__';
    const progressCur = document.createElement('div');
    progressCur.className = '__yt_mac_progress_cur__';
    const scrubber = document.createElement('div');
    scrubber.className = '__yt_mac_scrubber__';
    progressCur.appendChild(scrubber);
    progressBg.appendChild(progressBuf);
    progressBg.appendChild(progressCur);
    progressWrap.appendChild(progressBg);

    const row = document.createElement('div');
    row.className = '__yt_mac_row__';

    const left = document.createElement('div');
    left.className = '__yt_mac_group__';

    const playBtn = document.createElement('button');
    playBtn.className = '__yt_mac_icon_btn__';
    setBtnIcon(playBtn, 'pause');

    const volWrap = document.createElement('div');
    volWrap.className = '__yt_mac_vol_wrap__';

    const muteBtn = document.createElement('button');
    muteBtn.className = '__yt_mac_icon_btn__';
    setBtnIcon(muteBtn, savedMuted ? 'muted' : 'volume');

    const volSlider = document.createElement('input');
    volSlider.type = 'range';
    volSlider.min = '0';
    volSlider.max = '1';
    volSlider.step = '0.05';
    volSlider.value = String(savedMuted ? 0 : savedVolume);
    volSlider.className = '__yt_mac_vol__';
    volWrap.append(muteBtn, volSlider);

    const timeLabel = document.createElement('span');
    timeLabel.className = '__yt_mac_time__';
    timeLabel.textContent = `0:00 / ${formatTime(stream.duration_secs)}`;

    left.append(playBtn, volWrap, timeLabel);

    const right = document.createElement('div');
    right.className = '__yt_mac_group__';

    const ccBtn = document.createElement('button');
    ccBtn.className = '__yt_mac_icon_btn__';
    ccBtn.title = 'Subtitles/closed captions (c)';
    setBtnIcon(ccBtn, 'subtitles');
    const availableCaptions = Array.isArray(stream.caption_tracks) ? stream.caption_tracks : [];
    if (!availableCaptions.length) {
      ccBtn.style.opacity = '0.35';
    }

    const vietsubBtn = document.createElement('button');
    vietsubBtn.id = '__yt_mac_hybrid_vs_btn__';
    vietsubBtn.className = '__yt_mac_icon_btn__';
    vietsubBtn.title = 'Phụ đề dịch';
    const vsPill = document.createElement('span');
    vsPill.className = '__yt_mac_vs_pill__';
    if (typeof window.__YT_MAC_MAKE_VIETSUB_ICON__ === 'function') {
      vsPill.appendChild(window.__YT_MAC_MAKE_VIETSUB_ICON__());
    }
    vietsubBtn.appendChild(vsPill);
    const subCfg = window.__YT_MAC_CONFIG__ && window.__YT_MAC_CONFIG__.subtitle;
    if (subCfg && (subCfg.enabled || subCfg.bilingual)) {
      vietsubBtn.classList.add('vs-active');
    }
    vietsubBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof window.__YT_MAC_TOGGLE_VIETSUB_POPUP__ === 'function') {
        window.__YT_MAC_TOGGLE_VIETSUB_POPUP__();
      }
    });

    const settingsBtn = document.createElement('button');
    settingsBtn.className = '__yt_mac_icon_btn__';
    settingsBtn.title = 'Settings';
    setBtnIcon(settingsBtn, 'settings');

    const loopBtn = document.createElement('button');
    loopBtn.className = '__yt_mac_icon_btn__';
    loopBtn.title = 'Loop video';
    setBtnIcon(loopBtn, 'loop');

    const supportsPip = Boolean(
      (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') ||
        (typeof video.webkitSupportsPresentationMode === 'function' &&
          video.webkitSupportsPresentationMode('picture-in-picture'))
    );

    const pipBtn = document.createElement('button');
    pipBtn.className = '__yt_mac_icon_btn__';
    pipBtn.title = 'Picture-in-Picture';
    setBtnIcon(pipBtn, 'pip');
    if (!supportsPip) {
      pipBtn.style.display = 'none';
    }

    const theaterBtn = document.createElement('button');
    theaterBtn.className = '__yt_mac_icon_btn__';
    theaterBtn.title = 'Theater mode (t)';
    setBtnIcon(theaterBtn, 'theater');

    const fsBtn = document.createElement('button');
    fsBtn.className = '__yt_mac_icon_btn__';
    fsBtn.title = 'Full screen (f)';
    setBtnIcon(fsBtn, 'fullscreen');

    right.append(vietsubBtn, ccBtn, settingsBtn, loopBtn, pipBtn, theaterBtn, fsBtn);
    row.append(left, right);
    controls.append(progressWrap, row);

    const captionBox = document.createElement('div');
    captionBox.id = '__yt_mac_captions__';
    const captionSpan = document.createElement('span');
    captionBox.appendChild(captionSpan);

    // YouTube-style settings popover (Speed, Quality & Subtitles)
    const settingsMenu = document.createElement('div');
    settingsMenu.className = '__yt_mac_settings_menu__';

    const speedRow = document.createElement('div');
    speedRow.className = '__yt_mac_menu_row__';
    const speedLbl = document.createElement('span');
    speedLbl.textContent = 'Playback speed';
    const speedSel = document.createElement('select');
    speedSel.className = '__yt_mac_menu_select__';
    for (const sp of [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]) {
      const opt = document.createElement('option');
      opt.value = String(sp);
      opt.textContent = sp === 1 ? 'Normal' : `${sp}x`;
      if (sp === 1) opt.selected = true;
      speedSel.appendChild(opt);
    }
    speedRow.append(speedLbl, speedSel);

    const qualityRow = document.createElement('div');
    qualityRow.className = '__yt_mac_menu_row__';
    const qualityLbl = document.createElement('span');
    qualityLbl.textContent = 'Quality';
    const qualitySel = document.createElement('select');
    qualitySel.className = '__yt_mac_menu_select__';
    for (const tr of supportedVideos) {
      const opt = document.createElement('option');
      opt.value = tr.url;
      opt.textContent = tr.label;
      if (tr.url === selectedTrack.url) opt.selected = true;
      qualitySel.appendChild(opt);
    }
    qualityRow.append(qualityLbl, qualitySel);
    settingsMenu.append(speedRow, qualityRow);

    let captionSel = null;
    if (availableCaptions.length) {
      const capRow = document.createElement('div');
      capRow.className = '__yt_mac_menu_row__';
      const capLbl = document.createElement('span');
      capLbl.textContent = 'Subtitles';
      captionSel = document.createElement('select');
      captionSel.className = '__yt_mac_menu_select__';
      const offOpt = document.createElement('option');
      offOpt.value = '';
      offOpt.textContent = 'Off';
      captionSel.appendChild(offOpt);
      for (const ct of availableCaptions) {
        const opt = document.createElement('option');
        opt.value = ct.url;
        opt.textContent = ct.label;
        captionSel.appendChild(opt);
      }
      capRow.append(capLbl, captionSel);
      settingsMenu.append(capRow);
    }

    root.append(video, captionBox, controls, settingsMenu);

    if (getComputedStyle(host).position === 'static') {
      host.style.position = 'relative';
    }
    host.appendChild(root);

    // MSE pipeline state
    const ms = new MediaSource();
    ms.__ytMacHybridMs = true;
    objectUrl = URL.createObjectURL(ms);
    video.src = objectUrl;

    let vBuf = null;
    let aBuf = null;
    let vSegments = [];
    let aSegments = [];
    const vLoaded = new Set();
    const aLoaded = new Set();
    let vPumping = false;
    let aPumping = false;
    let vFailures = 0;
    let aFailures = 0;
    let currentVideoTrack = selectedTrack;
    let activeCaptionUrl = '';
    let activeCaptionCues = [];

    function parseVttTime(str) {
      const parts = str.trim().split(':');
      if (parts.length === 3) {
        return parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
      }
      if (parts.length === 2) {
        return parseFloat(parts[0]) * 60 + parseFloat(parts[1]);
      }
      return NaN;
    }

    function parseVtt(vttText) {
      const cues = [];
      const blocks = vttText.replace(/\r/g, '').split(/\n\n+/);
      for (const block of blocks) {
        const lines = block.split('\n').filter(Boolean);
        const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
        if (timeLineIdx === -1) continue;
        const [startStr, endPart] = lines[timeLineIdx].split('-->');
        const endStr = (endPart || '').trim().split(/\s+/)[0];
        const start = parseVttTime(startStr);
        const end = parseVttTime(endStr);
        if (!isFinite(start) || !isFinite(end)) continue;
        const text = lines
          .slice(timeLineIdx + 1)
          .join('\n')
          .replace(/<[^>]+>/g, '')
          .trim();
        if (text) cues.push({ start, end, text });
      }
      return cues;
    }

    function syncNativeCaptionsState(wantEnabled) {
      try {
        const ytCcBtn = document.querySelector('#movie_player .ytp-subtitles-button');
        if (!ytCcBtn) return;
        const currentlyOn = ytCcBtn.getAttribute('aria-pressed') === 'true';
        if (currentlyOn !== wantEnabled) ytCcBtn.click();
      } catch (_) {}
    }

    async function setCaptionTrack(trackUrl) {
      activeCaptionUrl = trackUrl || '';
      activeCaptionCues = [];
      if (captionSel) captionSel.value = activeCaptionUrl;

      if (!activeCaptionUrl) {
        ccBtn.classList.remove('cc-active');
        captionBox.style.display = 'none';
        captionSpan.textContent = '';
        syncNativeCaptionsState(false);
        return;
      }

      ccBtn.classList.add('cc-active');
      syncNativeCaptionsState(true);
      try {
        const buf = await fetchRange(activeCaptionUrl, 0, 524287, abortCtrl.signal);
        if (destroyed || activeCaptionUrl !== trackUrl) return;
        const text = new TextDecoder('utf-8').decode(buf);
        activeCaptionCues = parseVtt(text);
      } catch (_) {}
    }

    function updateCaptionDisplay(curSec) {
      if (!activeCaptionUrl || !activeCaptionCues.length) {
        captionBox.style.display = 'none';
        return;
      }
      const match = activeCaptionCues.find((c) => curSec >= c.start && curSec <= c.end);
      if (match) {
        captionSpan.textContent = match.text;
        captionBox.style.display = 'block';
      } else {
        captionBox.style.display = 'none';
      }
    }

    function pickDefaultCaption() {
      if (!availableCaptions.length) return null;
      return (
        availableCaptions.find((c) => c.lang.startsWith('vi')) ||
        availableCaptions.find((c) => c.lang.startsWith('en')) ||
        availableCaptions[0]
      );
    }

    function toggleCaptions() {
      if (!availableCaptions.length) return;
      if (activeCaptionUrl) {
        setCaptionTrack('');
      } else {
        const def = pickDefaultCaption();
        if (def) setCaptionTrack(def.url);
      }
    }

    function toggleTheaterMode() {
      const ytSizeBtn = document.querySelector('#movie_player .ytp-size-button');
      if (ytSizeBtn) ytSizeBtn.click();
    }

    activeDestroyFn = () => {
      destroyed = true;
      abortCtrl.abort();
      if (pumpTimer) {
        clearInterval(pumpTimer);
        pumpTimer = null;
      }
      if (hideControlsTimer) {
        clearTimeout(hideControlsTimer);
        hideControlsTimer = null;
      }
      window.__YT_MAC_HYBRID_SEEK__ = null;

      // Explicitly release MSE SourceBuffers & GPU media decoder memory
      try {
        if (ms && ms.readyState === 'open') {
          if (vBuf) {
            try {
              if (vBuf.updating) vBuf.abort();
              ms.removeSourceBuffer(vBuf);
            } catch (_) {}
          }
          if (aBuf) {
            try {
              if (aBuf.updating) aBuf.abort();
              ms.removeSourceBuffer(aBuf);
            } catch (_) {}
          }
          try {
            ms.endOfStream();
          } catch (_) {}
        }
      } catch (_) {}

      vBuf = null;
      aBuf = null;
      vSegments = [];
      aSegments = [];
      activeCaptionCues = [];
      vLoaded.clear();
      aLoaded.clear();

      try {
        video.pause();
        video.removeAttribute('src');
        video.srcObject = null;
        video.load();
      } catch (_) {}
      if (objectUrl) {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch (_) {}
        objectUrl = null;
      }
    };

    function findSegmentIndex(segments, sec) {
      for (let i = 0; i < segments.length; i++) {
        if (sec < segments[i].endSec) return i;
      }
      return Math.max(0, segments.length - 1);
    }

    async function loadTrackInitAndSidx(track, sb) {
      const [initBuf, idxBuf] = await Promise.all([
        fetchRange(track.url, track.init_range[0], track.init_range[1], abortCtrl.signal),
        fetchRange(track.url, track.index_range[0], track.index_range[1], abortCtrl.signal),
      ]);
      if (destroyed) return [];
      await appendToBuffer(sb, initBuf);
      return parseSidx(idxBuf, track.index_range[1]);
    }

    async function pumpTrack(kind) {
      if (destroyed || ms.readyState !== 'open') return;
      const isVideo = kind === 'video';
      if (isVideo ? vPumping : aPumping) return;

      const sb = isVideo ? vBuf : aBuf;
      const segs = isVideo ? vSegments : aSegments;
      const loaded = isVideo ? vLoaded : aLoaded;
      const track = isVideo ? currentVideoTrack : stream.audio_track;
      if (!sb || !segs.length) return;

      const cur = video.currentTime || 0;
      const startIdx = findSegmentIndex(segs, cur);

      // Buffer up to 18s ahead (native player hands off around ~8-14s well before 40s PO-token cutoff)
      let targetIdx = -1;
      for (let i = startIdx; i < segs.length; i++) {
        if (segs[i].startSec > cur + 18) break;
        if (!loaded.has(i)) {
          targetIdx = i;
          break;
        }
      }

      if (targetIdx === -1) return;

      if (isVideo) vPumping = true;
      else aPumping = true;

      try {
        const seg = segs[targetIdx];
        const data = await fetchRange(track.url, seg.byteStart, seg.byteEnd, abortCtrl.signal);
        if (destroyed || ms.readyState !== 'open') return;
        await appendToBuffer(sb, data);
        loaded.add(targetIdx);
        if (isVideo) vFailures = 0;
        else aFailures = 0;
      } catch (err) {
        if (!destroyed && err && err.name !== 'AbortError') {
          const fails = isVideo ? ++vFailures : ++aFailures;
          if (fails >= 3) {
            handoffToNative(`mse_pump_${kind}_${err.message || err}`, true);
          }
        }
      } finally {
        if (isVideo) vPumping = false;
        else aPumping = false;
      }
    }

    // Check if YouTube's native player has finished its background warmup -> hand off seamlessly!
    function checkSeamlessNativeHandoff() {
      if (destroyed || handoffInProgress) return;
      if (video.currentTime < 3.0) return;

      const nativePlayer = document.getElementById('movie_player');
      const nativeVideo = document.querySelector('#movie_player video.html5-main-video');
      if (!nativePlayer || !nativeVideo) return;

      const adActive =
        nativePlayer.classList.contains('ad-showing') ||
        nativePlayer.classList.contains('ad-interrupting');
      if (adActive) return;

      // Ensure native player has HAVE_ENOUGH_DATA AND buffered past our current playback position
      if (
        nativeVideo.readyState >= 4 &&
        isFinite(nativeVideo.duration) &&
        nativeVideo.duration > 0 &&
        nativeVideo.currentTime > 0.3
      ) {
        let coversCurrent = false;
        for (let i = 0; i < nativeVideo.buffered.length; i++) {
          if (
            nativeVideo.buffered.start(i) <= video.currentTime &&
            nativeVideo.buffered.end(i) >= video.currentTime + 2.5
          ) {
            coversCurrent = true;
            break;
          }
        }
        if (coversCurrent || video.currentTime > 15.0) {
          handoffToNative('seamless_handoff', false);
        }
      }
    }

    function seekTo(targetSec) {
      const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : stream.duration_secs;
      const clamped = Math.max(0, Math.min(dur || targetSec, targetSec));
      video.currentTime = clamped;
      pumpTrack('video');
      pumpTrack('audio');
    }
    window.__YT_MAC_HYBRID_SEEK__ = seekTo;

    ms.addEventListener(
      'sourceopen',
      async () => {
        try {
          if (stream.duration_secs > 0) {
            try {
              ms.duration = stream.duration_secs;
            } catch (_) {}
          }
          vBuf = ms.addSourceBuffer(currentVideoTrack.mime_type);
          aBuf = ms.addSourceBuffer(stream.audio_track.mime_type);

          const [vs, as_] = await Promise.all([
            loadTrackInitAndSidx(currentVideoTrack, vBuf),
            loadTrackInitAndSidx(stream.audio_track, aBuf),
          ]);
          if (destroyed) return;
          vSegments = vs;
          aSegments = as_;

          if (!vSegments.length || !aSegments.length) {
            handoffToNative('empty_sidx', true);
            return;
          }

          try {
            const tParam = new URL(window.location.href).searchParams.get('t');
            if (tParam) {
              const s = parseInt(tParam, 10);
              if (s > 0) video.currentTime = s;
            }
          } catch (_) {}

          await Promise.all([pumpTrack('video'), pumpTrack('audio')]);
          if (destroyed) return;

          keepNativeMutedWarmup();
          video.play().catch(() => {});

          pumpTimer = setInterval(() => {
            if (destroyed) return;
            keepNativeMutedWarmup();
            checkSeamlessNativeHandoff();
            if (destroyed) return;
            pumpTrack('video');
            pumpTrack('audio');

            const dur =
              isFinite(video.duration) && video.duration > 0
                ? video.duration
                : stream.duration_secs;
            if (dur > 0) {
              progressCur.style.width = `${Math.min(100, (video.currentTime / dur) * 100)}%`;
              if (video.buffered.length > 0) {
                const bufEnd = video.buffered.end(video.buffered.length - 1);
                progressBuf.style.width = `${Math.min(100, (bufEnd / dur) * 100)}%`;
              }
              timeLabel.textContent = `${formatTime(video.currentTime)} / ${formatTime(dur)}`;
            }
            updateCaptionDisplay(video.currentTime);
          }, 250);
        } catch (err) {
          if (!destroyed && err && err.name !== 'AbortError') {
            handoffToNative(`mse_init_${err.message || err}`, true);
          }
        }
      },
      { once: true }
    );

    video.addEventListener('error', () => {
      if (destroyed) return;
      const code = video.error ? video.error.code : 'none';
      handoffToNative(`mse_video_error_code=${code}`, true);
    });
    video.addEventListener('play', () => {
      setBtnIcon(playBtn, 'pause');
    });
    video.addEventListener('pause', () => {
      setBtnIcon(playBtn, 'play');
    });

    function togglePlay() {
      settingsMenu.classList.remove('open');
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    }
    playBtn.addEventListener('click', togglePlay);
    video.addEventListener('click', togglePlay);
    video.addEventListener('dblclick', () => fsBtn.click());

    muteBtn.addEventListener('click', () => {
      video.muted = !video.muted;
      savedMuted = video.muted;
      setBtnIcon(muteBtn, video.muted ? 'muted' : 'volume');
      volSlider.value = String(video.muted ? 0 : video.volume);
    });

    volSlider.addEventListener('input', () => {
      const val = parseFloat(volSlider.value);
      video.volume = val;
      video.muted = val === 0;
      savedVolume = val > 0 ? val : savedVolume;
      savedMuted = video.muted;
      setBtnIcon(muteBtn, video.muted ? 'muted' : 'volume');
    });

    progressWrap.addEventListener('click', (e) => {
      const rect = progressWrap.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : stream.duration_secs;
      if (dur > 0) seekTo(ratio * dur);
    });

    settingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      settingsMenu.classList.toggle('open');
    });

    speedSel.addEventListener('change', () => {
      video.playbackRate = parseFloat(speedSel.value) || 1;
    });

    qualitySel.addEventListener('change', async () => {
      const nextTrack = supportedVideos.find((t) => t.url === qualitySel.value);
      if (!nextTrack || !vBuf) return;
      currentVideoTrack = nextTrack;
      vLoaded.clear();
      try {
        vSegments = await loadTrackInitAndSidx(currentVideoTrack, vBuf);
        pumpTrack('video');
      } catch (_) {}
    });

    ccBtn.addEventListener('click', toggleCaptions);
    if (captionSel) {
      captionSel.addEventListener('change', () => setCaptionTrack(captionSel.value));
    }
    theaterBtn.addEventListener('click', toggleTheaterMode);

    loopBtn.addEventListener('click', () => {
      video.loop = !video.loop;
      loopBtn.classList.toggle('cc-active', video.loop);
      loopBtn.classList.toggle('loop-active', video.loop);
      loopBtn.title = video.loop ? 'Loop: ON' : 'Loop: OFF';
    });

    const postIpc = (obj) => {
      if (window.ipc && typeof window.ipc.postMessage === 'function') {
        try { window.ipc.postMessage(JSON.stringify(obj)); } catch (_) {}
      }
    };

    video.addEventListener('enterpictureinpicture', () => {
      postIpc({ type: 'pip_state', active: true });
    });
    video.addEventListener('leavepictureinpicture', () => {
      postIpc({ type: 'pip_state', active: false });
      setTimeout(() => {
        if (!video.paused) postIpc({ type: 'restore_window' });
      }, 60);
    });
    let hybridWasWebkitPip = false;
    video.addEventListener('webkitpresentationmodechanged', () => {
      const mode = video.webkitPresentationMode;
      if (mode === 'picture-in-picture') {
        hybridWasWebkitPip = true;
        postIpc({ type: 'pip_state', active: true });
      } else if (hybridWasWebkitPip) {
        hybridWasWebkitPip = false;
        postIpc({ type: 'pip_state', active: false });
        setTimeout(() => {
          if (!video.paused) postIpc({ type: 'restore_window' });
        }, 60);
      }
    });

    pipBtn.addEventListener('click', () => {
      if (document.pictureInPictureElement) {
        document.exitPictureInPicture().catch(() => {});
      } else if (video.webkitPresentationMode === 'picture-in-picture' && video.webkitSetPresentationMode) {
        video.webkitSetPresentationMode('inline');
      } else if (typeof video.requestPictureInPicture === 'function') {
        video.requestPictureInPicture().catch(() => {
          if (typeof video.webkitSetPresentationMode === 'function') {
            try { video.webkitSetPresentationMode('picture-in-picture'); } catch (_) {}
          }
        });
      } else if (typeof video.webkitSetPresentationMode === 'function') {
        try { video.webkitSetPresentationMode('picture-in-picture'); } catch (_) {}
      }
    });

    function toggleHostFullscreen() {
      const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      const ytFsBtn = document.querySelector('#movie_player .ytp-fullscreen-button');
      if (ytFsBtn) {
        ytFsBtn.click();
        // Safety fallback if YouTube's internal button did not toggle browser fullscreen
        setTimeout(() => {
          const nowFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
          if (nowFs === isFs) {
            if (isFs) {
              if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
              else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
            } else {
              const fsTarget =
                document.querySelector('ytd-watch-flexy') ||
                document.getElementById('movie_player') ||
                host ||
                root;
              if (fsTarget.requestFullscreen) fsTarget.requestFullscreen().catch(() => {});
              else if (fsTarget.webkitRequestFullscreen) fsTarget.webkitRequestFullscreen();
            }
          }
        }, 120);
        return;
      }

      const fsTarget =
        document.querySelector('ytd-watch-flexy') ||
        document.getElementById('movie_player') ||
        host ||
        root;
      if (isFs) {
        if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } else if (fsTarget.requestFullscreen) {
        fsTarget.requestFullscreen().catch(() => {});
      } else if (fsTarget.webkitRequestFullscreen) {
        fsTarget.webkitRequestFullscreen();
      } else if (video.webkitEnterFullscreen) {
        video.webkitEnterFullscreen();
      }
    }

    fsBtn.addEventListener('click', toggleHostFullscreen);

    function wakeControls() {
      root.classList.remove('controls-hidden');
      if (hideControlsTimer) clearTimeout(hideControlsTimer);
      hideControlsTimer = setTimeout(() => {
        if (!video.paused && !settingsMenu.classList.contains('open')) {
          root.classList.add('controls-hidden');
        }
      }, 2600);
    }
    root.addEventListener('mousemove', wakeControls);
    root.addEventListener('mouseenter', wakeControls);
    wakeControls();
  }

  document.addEventListener(
    'keydown',
    (e) => {
      const root = document.getElementById('__yt_mac_hybrid_root__');
      if (!root) return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;

      const video = document.getElementById('__yt_mac_hybrid_video__');
      if (!video) return;

      if (e.code === 'Space' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        e.stopPropagation();
        if (video.paused) video.play().catch(() => {});
        else video.pause();
      } else if (e.key === 'ArrowRight' || e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        e.stopPropagation();
        const delta = e.key === 'ArrowRight' ? 5 : 10;
        if (window.__YT_MAC_HYBRID_SEEK__) window.__YT_MAC_HYBRID_SEEK__(video.currentTime + delta);
      } else if (e.key === 'ArrowLeft' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        e.stopPropagation();
        const delta = e.key === 'ArrowLeft' ? 5 : 10;
        if (window.__YT_MAC_HYBRID_SEEK__) window.__YT_MAC_HYBRID_SEEK__(video.currentTime - delta);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        e.stopPropagation();
        video.muted = !video.muted;
        savedMuted = video.muted;
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        e.stopPropagation();
        const cc = root.querySelector('[title^="Subtitles"]');
        if (cc) cc.click();
      } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        e.stopPropagation();
        const ytSizeBtn = document.querySelector('#movie_player .ytp-size-button');
        if (ytSizeBtn) ytSizeBtn.click();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        e.stopPropagation();
        const ytFsBtn = document.querySelector('#movie_player .ytp-fullscreen-button');
        if (ytFsBtn) {
          ytFsBtn.click();
          return;
        }
        const fsTarget =
          document.querySelector('ytd-watch-flexy') ||
          document.getElementById('movie_player') ||
          root;
        if (document.fullscreenElement || document.webkitFullscreenElement) {
          if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
          else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        } else if (fsTarget.requestFullscreen) {
          fsTarget.requestFullscreen().catch(() => {});
        } else if (fsTarget.webkitRequestFullscreen) {
          fsTarget.webkitRequestFullscreen();
        }
      }
    },
    true
  );

  window.__YT_MAC_HYBRID_READY__ = function (videoId, streamInfo) {
    if (videoId !== activeVideoId) return;
    if (fallbackTimer) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    if (
      !window.__YT_MAC_CONFIG__ ||
      !window.__YT_MAC_CONFIG__.adblockEnabled ||
      !window.__YT_MAC_CONFIG__.hybridPlayerEnabled
    ) {
      handoffToNative(null, false);
      return;
    }
    if (
      !streamInfo ||
      !streamInfo.audio_track ||
      !streamInfo.video_tracks ||
      !streamInfo.video_tracks.length
    ) {
      handoffToNative('innertube_unavailable', true);
      return;
    }
    mountHybridPlayer(streamInfo);
  };

  window.__YT_MAC_GET_ACTIVE_VIDEO__ = function () {
    return (
      document.getElementById('__yt_mac_hybrid_video__') ||
      document.querySelector('video.html5-main-video')
    );
  };

  window.__YT_MAC_SEEK_ACTIVE_VIDEO__ = function (sec) {
    if (document.getElementById('__yt_mac_hybrid_video__') && window.__YT_MAC_HYBRID_SEEK__) {
      window.__YT_MAC_HYBRID_SEEK__(sec);
      return;
    }
    const v = document.querySelector('video.html5-main-video');
    if (v) v.currentTime = sec;
  };

  function onRouteCheck() {
    const enabled = Boolean(
      window.__YT_MAC_CONFIG__ &&
        window.__YT_MAC_CONFIG__.adblockEnabled &&
        window.__YT_MAC_CONFIG__.hybridPlayerEnabled
    );
    const vid = getWatchVideoId();

    if (!enabled || !vid) {
      if (activeVideoId !== null) {
        activeVideoId = null;
        // Keep handedOffVideoId while YouTube Miniplayer is active so expanding back never reloads
        const miniplayerActive = Boolean(document.querySelector('ytd-miniplayer[active]'));
        if (!miniplayerActive) {
          handedOffVideoId = null;
        }
        destroyHybridOverlay();
        nativeMutedForWarmup = false;
        const nativeVideo = document.querySelector('#movie_player video.html5-main-video');
        if (nativeVideo) nativeVideo.muted = savedMuted;
      }
      return;
    }

    if (vid === handedOffVideoId) return;
    if (vid === activeVideoId) {
      keepNativeMutedWarmup();
      return;
    }

    // Skip Fast Player when starting mid-video (t >= 20s): IOS InnerTube segments beyond ~35s
    // require a PO Token and return HTTP 403, so letting native YouTube player start directly
    // at &t=... is faster and avoids an immediate error fallback.
    try {
      const tParam = new URL(window.location.href).searchParams.get('t');
      if (tParam && parseInt(tParam, 10) >= 20) {
        handedOffVideoId = vid;
        activeVideoId = vid;
        return;
      }
    } catch (_) {}

    // If native YouTube player is already loaded/playing this exact video (e.g. expanded from Miniplayer
    // or a live stream), do not interrupt or reload it with Fast Player.
    const nativePlayer = document.getElementById('movie_player');
    const nativeVideo = document.querySelector('#movie_player video.html5-main-video');
    const nativeData =
      nativePlayer && typeof nativePlayer.getVideoData === 'function'
        ? nativePlayer.getVideoData()
        : null;
    if (nativeData && nativeData.video_id === vid && nativeData.isLive) {
      handedOffVideoId = vid;
      activeVideoId = vid;
      return;
    }
    const isNativeAd =
      nativePlayer &&
      (nativePlayer.classList.contains('ad-showing') ||
        nativePlayer.classList.contains('ad-interrupting'));
    if (
      nativeVideo &&
      nativeData &&
      nativeData.video_id === vid &&
      nativeVideo.readyState >= 2 &&
      nativeVideo.currentTime > 0.3 &&
      !isNativeAd
    ) {
      handedOffVideoId = vid;
      activeVideoId = vid;
      return;
    }

    activeVideoId = vid;
    handedOffVideoId = null;
    destroyHybridOverlay();
    nativeMutedForWarmup = true;
    keepNativeMutedWarmup();

    if (window.ipc && typeof window.ipc.postMessage === 'function') {
      window.ipc.postMessage(
        JSON.stringify({
          type: 'hybrid_fetch',
          video_id: vid,
        })
      );
      fallbackTimer = setTimeout(() => {
        if (!activeStream && activeVideoId === vid) {
          handoffToNative('extractor_timeout', true);
        }
      }, 2500);
    } else {
      handoffToNative('no_ipc', true);
    }
  }

  function init() {
    window.addEventListener('yt-navigate-finish', () => setTimeout(onRouteCheck, 50));
    setInterval(onRouteCheck, 250);
    onRouteCheck();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
