(function () {
  'use strict';

  if (!/(^|\.)youtube\.com$/.test(window.location.hostname)) return;

  if (window.__YT_MAC_SPONSORBLOCK_LOADED__) return;
  window.__YT_MAC_SPONSORBLOCK_LOADED__ = true;

  let currentVideoId = null;
  let currentSegments = [];
  let lastSkippedUuid = null;

  function getVideoId() {
    try {
      const url = new URL(window.location.href);
      if (url.pathname === '/watch') {
        return url.searchParams.get('v');
      }
      if (url.pathname.startsWith('/shorts/')) {
        return url.pathname.split('/')[2] || null;
      }
    } catch (_) {}
    return null;
  }

  function showToast(message) {
    const player = document.querySelector('#movie_player') || document.body;
    if (!player) return;

    const existing = document.getElementById('__yt_mac_sb_toast__');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = '__yt_mac_sb_toast__';
    toast.textContent = message;
    Object.assign(toast.style, {
      position: 'absolute',
      bottom: '64px',
      right: '20px',
      zIndex: '9999',
      background: 'rgba(20, 20, 20, 0.88)',
      color: '#fff',
      padding: '8px 14px',
      borderRadius: '8px',
      fontSize: '13px',
      fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif',
      pointerEvents: 'none',
      boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
      transition: 'opacity 0.25s ease',
    });

    player.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 300);
    }, 2200);
  }

  function requestSegmentsForCurrentVideo() {
    if (!window.__YT_MAC_CONFIG__ || !window.__YT_MAC_CONFIG__.sponsorblockEnabled) {
      currentSegments = [];
      currentVideoId = null;
      lastSkippedUuid = null;
      return;
    }

    const vid = getVideoId();
    if (!vid || vid === currentVideoId) return;

    currentVideoId = vid;
    currentSegments = [];
    lastSkippedUuid = null;

    if (window.ipc && typeof window.ipc.postMessage === 'function') {
      window.ipc.postMessage(
        JSON.stringify({
          type: 'sponsorblock_fetch',
          video_id: vid,
        })
      );
    }
  }

  window.__YT_MAC_SET_SEGMENTS__ = function (videoId, segments) {
    if (videoId === currentVideoId && Array.isArray(segments)) {
      currentSegments = segments;
    }
  };

  function checkAndSkip() {
    if (!window.__YT_MAC_CONFIG__ || !window.__YT_MAC_CONFIG__.sponsorblockEnabled) return;
    if (window.__YT_MAC_IS_AD_ACTIVE__ && window.__YT_MAC_IS_AD_ACTIVE__()) return;
    if (!currentSegments.length) return;

    const video =
      (window.__YT_MAC_GET_ACTIVE_VIDEO__ && window.__YT_MAC_GET_ACTIVE_VIDEO__()) ||
      document.querySelector('video.html5-main-video');
    if (!video || video.paused) return;

    const t = video.currentTime;
    for (const seg of currentSegments) {
      if (!seg.segment || seg.segment.length < 2) continue;
      const [start, end] = seg.segment;
      if (t >= start && t < end - 0.35 && lastSkippedUuid !== seg.UUID) {
        lastSkippedUuid = seg.UUID;
        if (window.__YT_MAC_SEEK_ACTIVE_VIDEO__) {
          window.__YT_MAC_SEEK_ACTIVE_VIDEO__(end);
        } else {
          video.currentTime = end;
        }
        showToast(`Đã bỏ qua: ${seg.category || 'sponsor'}`);
        break;
      }
    }
  }

  function init() {
    window.addEventListener('yt-navigate-finish', () => {
      setTimeout(requestSegmentsForCurrentVideo, 200);
    });

    // Polling fallback for SPA URL changes & playback time checks
    setInterval(() => {
      requestSegmentsForCurrentVideo();
      checkAndSkip();
    }, 350);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
