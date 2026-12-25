(function () {
  'use strict';

  if (window.__YT_MAC_HYBRID_LOADED__) return;
  window.__YT_MAC_HYBRID_LOADED__ = true;

  let activeVideoId = null;
  let activeStream = null;
  let activeDestroyFn = null;
  let fallbackTimer = null;
  let nativeSuppressed = false;
  let userForcedNativeForVideo = null;
  let savedVolume = 1.0;
  let savedMuted = false;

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

  function suppressNativePlayer(suppress) {
    nativeSuppressed = suppress;
    const nativeVideo = document.querySelector('#movie_player video.html5-main-video');
    if (nativeVideo && suppress) {
      nativeVideo.muted = true;
      if (!nativeVideo.paused) {
        try {
          nativeVideo.pause();
        } catch (_) {}
      }
    }
  }

  function destroyHybridOverlay() {
    if (fallbackTimer) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    if (activeDestroyFn) {
      try {
        activeDestroyFn();
      } catch (_) {}
      activeDestroyFn = null;
    }
    const existing = document.getElementById('__yt_mac_hybrid_root__');
    if (existing) existing.remove();
    activeStream = null;
  }

  function fallbackToNative(reason) {
    const hybridVideo = document.getElementById('__yt_mac_hybrid_video__');
    const resumeAt = hybridVideo && isFinite(hybridVideo.currentTime) ? hybridVideo.currentTime : 0;

    destroyHybridOverlay();
    nativeSuppressed = false;
    const nativeVideo = document.querySelector('#movie_player video.html5-main-video');
    if (nativeVideo) {
      nativeVideo.muted = false;
      if (resumeAt > 1) {
        const applyResume = () => {
          try {
            nativeVideo.currentTime = resumeAt;
          } catch (_) {}
        };
        if (nativeVideo.readyState >= 1) applyResume();
        else nativeVideo.addEventListener('loadedmetadata', applyResume, { once: true });
      }
      nativeVideo.play().catch(() => {});
    }
    if (reason && window.ipc) {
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
  }

  // Parse ISO BMFF sidx box to obtain exact segment byte & time ranges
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
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      #movie_player:has(#__yt_mac_hybrid_root__) > :not(#__yt_mac_hybrid_root__) {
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
        padding: 28px 14px 10px;
        background: linear-gradient(transparent, rgba(0, 0, 0, 0.85));
        color: #fff;
        display: flex;
        flex-direction: column;
        gap: 8px;
        transition: opacity 0.2s ease;
      }
      #__yt_mac_hybrid_root__.controls-hidden #__yt_mac_hybrid_controls__ {
        opacity: 0;
        pointer-events: none;
      }
      .__yt_mac_progress_wrap__ {
        position: relative;
        height: 14px;
        display: flex;
        align-items: center;
        cursor: pointer;
      }
      .__yt_mac_progress_bg__ {
        position: relative;
        width: 100%;
        height: 4px;
        background: rgba(255, 255, 255, 0.25);
        border-radius: 2px;
        overflow: hidden;
        transition: height 0.12s ease;
      }
      .__yt_mac_progress_wrap__:hover .__yt_mac_progress_bg__ {
        height: 6px;
      }
      .__yt_mac_progress_buf__ {
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        background: rgba(255, 255, 255, 0.45);
        width: 0%;
      }
      .__yt_mac_progress_cur__ {
        position: absolute;
        left: 0;
        top: 0;
        bottom: 0;
        background: #ff0033;
        width: 0%;
      }
      .__yt_mac_row__ {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        font-size: 13px;
      }
      .__yt_mac_group__ {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .__yt_mac_btn__ {
        background: rgba(255, 255, 255, 0.12);
        border: none;
        color: #fff;
        border-radius: 6px;
        padding: 4px 9px;
        font-size: 12px;
        cursor: pointer;
        line-height: 1.4;
      }
      .__yt_mac_btn__:hover {
        background: rgba(255, 255, 255, 0.24);
      }
      .__yt_mac_select__ {
        background: rgba(25, 25, 25, 0.9);
        color: #fff;
        border: 1px solid rgba(255, 255, 255, 0.25);
        border-radius: 6px;
        padding: 3px 6px;
        font-size: 12px;
        cursor: pointer;
      }
      .__yt_mac_badge__ {
        background: rgba(255, 0, 51, 0.22);
        border: 1px solid rgba(255, 0, 51, 0.55);
        color: #ff8099;
        border-radius: 999px;
        padding: 2px 8px;
        font-size: 11px;
        font-weight: 600;
      }
      .__yt_mac_vol__ {
        width: 72px;
        accent-color: #ff0033;
        cursor: pointer;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function mountHybridPlayer(stream) {
    if (typeof MediaSource === 'undefined') {
      fallbackToNative('no_mediasource');
      return;
    }

    ensureStyles();
    destroyHybridOverlay();

    const host =
      document.querySelector('#movie_player') ||
      document.querySelector('#player-container-inner') ||
      document.querySelector('ytd-player');
    if (!host) {
      fallbackToNative('no_player_host');
      return;
    }

    // Filter video tracks supported by browser MSE
    const supportedVideos = stream.video_tracks.filter((t) =>
      MediaSource.isTypeSupported(t.mime_type)
    );
    if (!supportedVideos.length || !MediaSource.isTypeSupported(stream.audio_track.mime_type)) {
      fallbackToNative('mse_codec_unsupported');
      return;
    }

    activeStream = stream;
    suppressNativePlayer(true);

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
    progressBg.appendChild(progressBuf);
    progressBg.appendChild(progressCur);
    progressWrap.appendChild(progressBg);

    const row = document.createElement('div');
    row.className = '__yt_mac_row__';

    const left = document.createElement('div');
    left.className = '__yt_mac_group__';

    const playBtn = document.createElement('button');
    playBtn.className = '__yt_mac_btn__';
    playBtn.textContent = '⏸';

    const muteBtn = document.createElement('button');
    muteBtn.className = '__yt_mac_btn__';
    muteBtn.textContent = savedMuted ? '🔇' : '🔊';

    const volSlider = document.createElement('input');
    volSlider.type = 'range';
    volSlider.min = '0';
    volSlider.max = '1';
    volSlider.step = '0.05';
    volSlider.value = String(savedMuted ? 0 : savedVolume);
    volSlider.className = '__yt_mac_vol__';

    const timeLabel = document.createElement('span');
    timeLabel.textContent = `0:00 / ${formatTime(stream.duration_secs)}`;

    const fastBadge = document.createElement('span');
    fastBadge.className = '__yt_mac_badge__';
    fastBadge.textContent = 'TubeNoad Fast';

    left.append(playBtn, muteBtn, volSlider, timeLabel, fastBadge);

    const right = document.createElement('div');
    right.className = '__yt_mac_group__';

    const speedSel = document.createElement('select');
    speedSel.className = '__yt_mac_select__';
    for (const sp of [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]) {
      const opt = document.createElement('option');
      opt.value = String(sp);
      opt.textContent = `${sp}x`;
      if (sp === 1) opt.selected = true;
      speedSel.appendChild(opt);
    }

    const qualitySel = document.createElement('select');
    qualitySel.className = '__yt_mac_select__';
    for (const tr of supportedVideos) {
      const opt = document.createElement('option');
      opt.value = tr.url;
      opt.textContent = tr.label;
      if (tr.url === selectedTrack.url) opt.selected = true;
      qualitySel.appendChild(opt);
    }

    const pipBtn = document.createElement('button');
    pipBtn.className = '__yt_mac_btn__';
    pipBtn.textContent = 'PiP';

    const nativeBtn = document.createElement('button');
    nativeBtn.className = '__yt_mac_btn__';
    nativeBtn.textContent = 'Native';
    nativeBtn.title = 'Switch to original YouTube player for this video';

    const fsBtn = document.createElement('button');
    fsBtn.className = '__yt_mac_btn__';
    fsBtn.textContent = '⛶';

    right.append(speedSel, qualitySel, pipBtn, nativeBtn, fsBtn);
    row.append(left, right);
    controls.append(progressWrap, row);
    root.append(video, controls);

    if (getComputedStyle(host).position === 'static') {
      host.style.position = 'relative';
    }
    host.appendChild(root);

    // MSE pipeline state
    const ms = new MediaSource();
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

    function evictOldBuffer(sb, curSec) {
      try {
        if (!sb || sb.updating || curSec < 45) return;
        const removeEnd = curSec - 30;
        if (sb.buffered.length > 0 && sb.buffered.start(0) < removeEnd - 5) {
          sb.remove(0, removeEnd);
        }
      } catch (_) {}
    }

    activeDestroyFn = () => {
      destroyed = true;
      abortCtrl.abort();
      if (pumpTimer) clearInterval(pumpTimer);
      if (hideControlsTimer) clearTimeout(hideControlsTimer);
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch (_) {}
      if (objectUrl) {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch (_) {}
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

      // Buffer up to 25 seconds ahead
      let targetIdx = -1;
      for (let i = startIdx; i < segs.length; i++) {
        if (segs[i].startSec > cur + 25) break;
        if (!loaded.has(i)) {
          targetIdx = i;
          break;
        }
      }

      if (targetIdx === -1) {
        if (
          vSegments.length > 0 &&
          aSegments.length > 0 &&
          vLoaded.has(vSegments.length - 1) &&
          aLoaded.has(aSegments.length - 1) &&
          !vBuf.updating &&
          !aBuf.updating &&
          ms.readyState === 'open'
        ) {
          try {
            ms.endOfStream();
          } catch (_) {}
        }
        return;
      }

      if (isVideo) vPumping = true;
      else aPumping = true;

      try {
        evictOldBuffer(sb, cur);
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
          // Only fall back after 3 consecutive segment failures (prevents spurious mid-video reloads)
          if (fails >= 3) {
            fallbackToNative(`mse_pump_${kind}_${err.message || err}`);
          }
        }
      } finally {
        if (isVideo) vPumping = false;
        else aPumping = false;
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
            fallbackToNative('empty_sidx');
            return;
          }

          // Respect ?t= parameter
          try {
            const tParam = new URL(window.location.href).searchParams.get('t');
            if (tParam) {
              const s = parseInt(tParam, 10);
              if (s > 0) video.currentTime = s;
            }
          } catch (_) {}

          // Load first segment of both tracks in parallel for sub-second start
          await Promise.all([pumpTrack('video'), pumpTrack('audio')]);
          if (destroyed) return;

          suppressNativePlayer(true);
          video.play().catch(() => {});

          pumpTimer = setInterval(() => {
            if (destroyed) return;
            if (nativeSuppressed) suppressNativePlayer(true);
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
          }, 250);
        } catch (err) {
          if (!destroyed && err && err.name !== 'AbortError') {
            fallbackToNative(`mse_init_${err.message || err}`);
          }
        }
      },
      { once: true }
    );

    video.addEventListener('error', () => {
      if (destroyed) return;
      const code = video.error ? video.error.code : 'none';
      fallbackToNative(`mse_video_error_code=${code}`);
    });
    video.addEventListener('play', () => {
      playBtn.textContent = '⏸';
    });
    video.addEventListener('pause', () => {
      playBtn.textContent = '▶';
    });

    function togglePlay() {
      if (video.paused) {
        suppressNativePlayer(true);
        video.play().catch(() => {});
      } else {
        video.pause();
      }
    }
    playBtn.addEventListener('click', togglePlay);
    video.addEventListener('click', togglePlay);
    video.addEventListener('dblclick', () => fsBtn.click());

    muteBtn.addEventListener('click', () => {
      video.muted = !video.muted;
      savedMuted = video.muted;
      muteBtn.textContent = video.muted ? '🔇' : '🔊';
      volSlider.value = String(video.muted ? 0 : video.volume);
    });

    volSlider.addEventListener('input', () => {
      const val = parseFloat(volSlider.value);
      video.volume = val;
      video.muted = val === 0;
      savedVolume = val > 0 ? val : savedVolume;
      savedMuted = video.muted;
      muteBtn.textContent = video.muted ? '🔇' : '🔊';
    });

    progressWrap.addEventListener('click', (e) => {
      const rect = progressWrap.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : stream.duration_secs;
      if (dur > 0) seekTo(ratio * dur);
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

    pipBtn.addEventListener('click', () => {
      if (document.pictureInPictureElement) {
        document.exitPictureInPicture().catch(() => {});
      } else if (video.requestPictureInPicture) {
        video.requestPictureInPicture().catch(() => {});
      }
    });

    nativeBtn.addEventListener('click', () => {
      userForcedNativeForVideo = activeVideoId;
      fallbackToNative('user_switched_native');
    });

    fsBtn.addEventListener('click', () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else if (root.requestFullscreen) {
        root.requestFullscreen().catch(() => {});
      } else if (video.webkitEnterFullscreen) {
        video.webkitEnterFullscreen();
      }
    });

    function wakeControls() {
      root.classList.remove('controls-hidden');
      if (hideControlsTimer) clearTimeout(hideControlsTimer);
      hideControlsTimer = setTimeout(() => {
        if (!video.paused) root.classList.add('controls-hidden');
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
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        e.stopPropagation();
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else if (root.requestFullscreen) root.requestFullscreen().catch(() => {});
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
    if (!window.__YT_MAC_CONFIG__ || !window.__YT_MAC_CONFIG__.hybridPlayerEnabled) {
      fallbackToNative(null);
      return;
    }
    if (
      !streamInfo ||
      !streamInfo.audio_track ||
      !streamInfo.video_tracks ||
      !streamInfo.video_tracks.length
    ) {
      fallbackToNative('innertube_unavailable');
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
      window.__YT_MAC_CONFIG__ && window.__YT_MAC_CONFIG__.hybridPlayerEnabled
    );
    const vid = getWatchVideoId();

    if (!enabled || !vid) {
      if (activeVideoId !== null) {
        activeVideoId = null;
        destroyHybridOverlay();
        nativeSuppressed = false;
      }
      return;
    }

    if (vid === userForcedNativeForVideo) return;
    if (vid === activeVideoId) {
      if (nativeSuppressed) suppressNativePlayer(true);
      return;
    }

    activeVideoId = vid;
    destroyHybridOverlay();
    suppressNativePlayer(true);

    if (window.ipc && typeof window.ipc.postMessage === 'function') {
      window.ipc.postMessage(
        JSON.stringify({
          type: 'hybrid_fetch',
          video_id: vid,
        })
      );
      fallbackTimer = setTimeout(() => {
        if (!activeStream && activeVideoId === vid) {
          fallbackToNative('extractor_timeout');
        }
      }, 2500);
    } else {
      fallbackToNative('no_ipc');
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
