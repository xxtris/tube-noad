(function () {
  'use strict';

  if (window !== window.top) return;
  if (window.location.hostname !== 'www.youtube.com') return;

  if (window.__YT_MAC_VIETSUB_LOADED__) return;
  window.__YT_MAC_VIETSUB_LOADED__ = true;

  const TARGET_LANGUAGES = [
    { code: 'vi', label: 'Tiếng Việt' },
    { code: 'en', label: 'English' },
    { code: 'ja', label: '日本語 (Japanese)' },
    { code: 'ko', label: '한국어 (Korean)' },
    { code: 'zh-Hans', label: '中文 (简体)' },
    { code: 'zh-Hant', label: '中文 (繁體)' },
    { code: 'fr', label: 'Français' },
    { code: 'de', label: 'Deutsch' },
    { code: 'es', label: 'Español' },
    { code: 'th', label: 'ไทย (Thai)' },
    { code: 'id', label: 'Bahasa Indonesia' },
    { code: 'ru', label: 'Русский' },
    { code: 'pt', label: 'Português' },
  ];

  const DEFAULT_SETTINGS = {
    enabled: false,
    target_lang: 'vi',
    bilingual: true,
    sidebar_bilingual: true,
    sidebar_highlight_orig: false,
    sidebar_position: 'right',
    sidebar_open: false,
    text_color: '#FFFFFF',
    font_size: 22,
    bg_color: '#000000',
    bg_opacity: 0.75,
    vi_x_pct: 50,
    vi_y_pct: 86,
    orig_text_color: '#E5E7EB',
    orig_font_size: 17,
    orig_bg_color: '#000000',
    orig_bg_opacity: 0.65,
    orig_x_pct: 50,
    orig_y_pct: 75,
  };

  let settings = Object.assign(
    {},
    DEFAULT_SETTINGS,
    (window.__YT_MAC_CONFIG__ && window.__YT_MAC_CONFIG__.subtitle) || {}
  );

  // Exact vector geometry from gemini-svg.svg (Trusted Types safe via createElementNS)
  const GEMINI_SVG_PATHS = [
    'M 72.27,402.58 C 50.50,373.38 34.74,345.53 26.70,309.61 C 20.33,281.18 18.69,252.17 22.73,223.23 C 30.28,169.09 57.87,118.38 98.67,82.01 C 108.19,73.52 118.45,66.37 128.79,58.97 C 141.97,49.53 157.44,43.07 172.20,36.72 C 200.58,24.51 239.32,19.54 270.10,20.47 C 286.07,20.96 301.98,23.62 317.47,27.36 C 366.04,39.10 403.63,62.83 438.92,97.77 L 417.96,116.43 C 410.24,108.84 402.48,101.58 394.13,94.68 C 361.29,67.57 317.16,51.68 274.94,48.64 C 202.80,43.45 135.89,74.61 91.03,130.72 C 76.53,148.86 67.27,168.76 59.28,190.30 C 55.32,200.99 52.11,212.77 50.62,224.07 C 45.17,265.37 50.27,307.05 68.45,344.73 C 74.01,356.25 80.66,367.88 88.57,378.00 C 92.56,383.11 100.07,390.65 101.15,396.90 C 101.92,401.32 96.60,417.07 94.86,421.93 L 78.93,475.35 C 92.16,469.33 105.91,464.17 118.95,457.75 L 136.32,450.26 C 140.87,447.94 155.90,440.72 160.32,440.67 C 165.46,440.60 170.65,444.09 175.14,446.25 C 184.12,450.59 193.86,453.18 203.26,456.31 C 207.98,457.89 213.01,458.56 217.83,459.74 C 244.28,466.24 274.65,465.57 301.24,460.31 C 339.77,452.69 369.11,436.77 400.30,413.45 L 422.04,397.50 C 450.20,375.54 479.78,355.38 508.18,333.71 C 507.48,329.51 506.08,325.60 506.67,321.18 C 508.12,310.35 517.70,301.81 528.64,301.69 C 531.87,301.65 535.03,302.75 538.16,303.20 L 575.70,258.68 C 581.16,252.23 586.26,244.56 592.80,239.15 C 603.92,229.95 619.70,229.26 628.98,241.59 C 635.02,249.62 634.90,258.71 634.78,268.29 C 634.72,273.48 634.37,278.72 628.32,280.14 C 623.10,281.36 619.52,276.93 618.82,272.29 C 617.66,264.57 622.43,248.85 611.17,247.13 C 603.60,245.98 596.64,257.00 592.40,262.05 L 549.08,313.18 C 549.95,317.34 551.72,321.37 551.40,325.80 C 550.51,338.21 540.22,347.17 527.90,346.70 C 524.30,346.56 521.16,345.20 517.74,344.36 C 494.96,366.09 470.94,386.54 447.80,407.89 C 426.63,427.42 404.83,447.27 379.32,461.04 C 344.16,480.02 305.91,490.88 265.83,491.81 C 241.31,492.38 216.26,489.41 192.78,482.31 C 185.21,480.01 177.42,477.61 170.19,474.41 C 167.83,473.36 162.47,470.19 160.09,470.19 C 157.41,470.19 140.07,478.74 136.28,480.38 L 80.44,504.57 C 71.40,508.53 56.82,517.92 48.22,508.53 C 40.23,499.81 46.53,487.95 49.49,478.43 C 57.33,453.29 63.63,427.46 72.27,402.58 Z M 518.63,324.37 A 10.24,10.24 0 1,0 539.10,324.37 A 10.24,10.24 0 1,0 518.63,324.37 Z',
    'M 482.44,414.98 L 502.87,396.34 C 511.53,404.85 520.46,413.09 530.11,420.47 C 574.76,454.64 632.56,469.40 688.21,462.40 C 704.14,460.40 720.65,456.44 735.50,450.41 C 741.00,448.18 756.64,440.24 761.43,440.70 C 766.63,441.19 783.61,449.53 788.95,452.27 L 810.93,461.62 L 842.26,475.27 C 838.70,464.81 835.40,454.09 832.59,443.43 C 830.47,435.41 827.48,427.64 825.34,419.60 C 823.75,413.63 818.69,402.21 819.94,396.44 C 821.53,389.13 828.53,383.49 832.79,377.64 C 839.46,368.45 845.10,358.67 850.60,348.79 C 869.52,314.85 877.48,262.80 870.44,224.59 C 866.56,203.54 860.75,182.14 850.55,163.14 C 811.39,90.24 739.65,46.94 656.57,48.24 C 637.57,48.54 611.45,51.91 593.77,58.76 C 581.32,63.59 568.98,68.15 557.17,74.55 C 543.05,82.21 530.58,92.10 517.71,101.62 L 495.95,117.52 L 458.91,144.70 L 413.08,178.87 C 413.53,182.01 414.56,185.09 414.51,188.33 C 414.37,199.06 406.45,208.06 396.06,210.25 C 391.61,211.19 387.41,209.62 383.18,209.08 L 351.53,246.32 C 331.14,270.26 316.06,286.61 285.78,298.14 C 265.44,305.87 244.12,305.77 222.69,305.85 L 179.18,305.84 L 161.17,350.64 L 123.44,350.65 C 136.77,319.20 149.55,287.50 162.83,255.99 C 177.14,222.03 191.98,188.19 205.67,153.97 L 243.23,154.01 L 287.83,260.32 C 274.50,263.31 266.13,263.71 252.55,263.72 C 243.74,240.14 233.56,216.83 224.00,193.51 C 213.18,221.25 202.26,248.93 190.91,276.45 L 244.39,276.48 C 269.43,276.48 288.59,277.02 311.16,264.19 C 322.91,257.51 331.32,246.90 339.97,236.81 L 371.98,199.44 C 370.72,194.61 368.98,190.25 369.64,185.13 C 371.14,173.34 381.96,165.04 393.59,165.62 C 397.06,165.79 400.18,167.15 403.48,167.95 C 415.44,158.00 426.47,146.96 438.16,136.70 C 450.66,125.72 463.00,114.48 475.26,103.23 C 492.77,87.14 510.35,70.04 530.92,57.82 C 575.23,31.47 619.74,18.71 671.61,20.49 C 700.30,21.48 728.48,28.66 754.90,39.45 C 845.44,76.42 904.53,168.19 900.36,265.87 C 899.04,296.90 891.68,328.48 877.82,356.31 C 874.87,362.24 872.16,368.41 868.55,373.98 C 862.26,383.70 855.60,393.01 848.83,402.39 C 851.44,410.07 853.19,418.00 855.78,425.68 L 866.54,461.00 L 871.85,479.18 C 875.22,487.74 880.28,500.67 872.91,508.34 C 863.74,517.88 850.28,508.79 840.75,504.63 C 822.15,496.52 803.44,488.74 784.93,480.42 C 781.70,478.96 763.06,470.14 761.14,470.17 C 759.50,470.20 741.54,477.99 737.95,479.18 C 721.87,484.53 705.21,488.51 688.35,490.41 C 624.80,497.55 564.80,480.04 513.47,442.58 C 502.28,434.41 492.23,424.73 482.44,414.98 Z M 381.83,188.05 A 10.25,10.25 0 1,0 402.33,188.05 A 10.25,10.25 0 1,0 381.83,188.05 Z',
    'M 325.54,350.66 L 287.57,350.67 L 273.25,315.19 C 284.72,312.00 294.92,308.83 305.74,303.61 C 312.71,319.10 318.75,335.10 325.54,350.66 Z',
    'M 460.21,166.11 C 467.81,165.81 468.14,173.90 469.16,179.36 C 472.30,196.30 476.30,212.54 487.92,225.88 C 498.16,237.66 514.29,243.54 529.25,246.35 C 535.83,247.59 548.08,246.51 550.14,254.42 C 551.50,259.64 547.41,263.31 542.68,264.09 C 540.05,264.52 537.35,264.45 534.73,264.97 C 518.55,268.18 502.87,272.32 490.34,283.74 C 477.99,294.99 472.81,312.41 469.85,328.31 C 468.70,334.47 469.71,345.58 461.08,346.41 C 454.05,347.10 452.69,339.61 451.93,334.45 C 449.54,318.00 445.70,300.25 434.27,287.48 C 422.95,274.83 407.52,269.42 391.40,265.89 C 385.10,264.52 373.52,266.23 370.97,258.55 C 369.67,254.66 371.59,250.12 375.59,248.81 L 392.38,246.21 C 406.50,243.35 420.01,238.23 430.82,228.42 C 443.00,217.36 448.57,199.49 451.35,183.80 C 452.45,177.58 451.25,166.45 460.21,166.11 Z M 501.53,256.26 C 478.62,245.27 470.28,238.06 460.56,214.09 C 449.60,237.78 443.83,245.57 419.32,256.14 C 443.74,266.60 449.60,274.69 460.50,298.13 C 470.88,275.05 477.90,266.51 501.53,256.26 Z',
    'M 534.22,165.63 C 560.58,125.29 600.43,100.15 648.84,97.29 L 648.78,81.21 C 655.22,85.30 662.18,88.75 668.80,92.65 C 675.38,96.53 682.02,100.56 688.76,104.10 C 675.47,112.05 662.19,119.91 648.79,127.67 L 648.82,111.84 C 602.23,115.87 573.43,135.65 546.48,172.99 C 549.74,180.67 553.16,186.33 550.26,195.12 C 545.74,208.85 528.93,214.78 516.79,206.96 C 503.12,198.15 503.57,177.92 516.71,168.99 C 522.22,165.24 528.06,165.93 534.22,165.63 Z M 518.69,187.97 A 10.26,10.26 0 1,0 539.20,187.97 A 10.26,10.26 0 1,0 518.69,187.97 Z',
    'M 272.44,431.52 L 232.25,407.91 C 245.57,399.85 259.09,392.25 272.47,384.35 L 272.39,400.89 C 283.19,399.03 294.02,398.03 304.45,394.41 C 336.12,383.45 355.64,366.52 374.66,339.39 C 371.63,333.37 368.33,327.71 369.76,320.61 C 372.83,305.35 390.04,296.85 403.73,304.95 C 416.03,312.22 418.22,330.25 408.07,340.32 C 401.70,346.63 395.61,346.44 387.37,346.71 C 382.27,353.96 377.13,361.03 371.42,367.84 C 352.73,390.12 323.09,405.94 295.11,412.41 C 287.66,414.13 280.03,414.72 272.43,415.41 L 272.44,431.52 Z M 381.74,324.34 A 10.35,10.35 0 1,0 402.44,324.34 A 10.35,10.35 0 1,0 381.74,324.34 Z',
  ];

  const GEMINI_SVG_RECTS = [
    [648.21, 211.57, 16.13, 89.29, 8.06],
    [677.77, 174.85, 16.17, 162.59, 8.08],
    [707.45, 144.10, 16.08, 224.12, 8.04],
    [736.93, 221.58, 16.13, 69.05, 8.07],
    [766.60, 192.03, 16.07, 128.54, 8.03],
    [796.38, 226.79, 16.09, 58.64, 8.04],
    [825.60, 239.60, 16.03, 32.95, 8.02],
  ];

  function createGeminiSvgIcon() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 921 533');
    svg.setAttribute('class', '__yt_mac_vs_svg__');
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('fill', 'currentColor');
    g.setAttribute('fill-rule', 'evenodd');
    for (const d of GEMINI_SVG_PATHS) {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', d);
      g.appendChild(p);
    }
    for (const [x, y, w, h, r] of GEMINI_SVG_RECTS) {
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rect.setAttribute('x', String(x));
      rect.setAttribute('y', String(y));
      rect.setAttribute('width', String(w));
      rect.setAttribute('height', String(h));
      rect.setAttribute('rx', String(r));
      rect.setAttribute('ry', String(r));
      g.appendChild(rect);
    }
    svg.appendChild(g);
    return svg;
  }
  window.__YT_MAC_MAKE_VIETSUB_ICON__ = createGeminiSvgIcon;

  const cuesCacheByVideoId = new Map();
  let currentVideoId = null;
  let currentSourceOverride = 'auto';
  let currentAvailableTracks = [];
  let currentDetectedSourceLang = '';
  let currentStatus = 'idle';
  let currentMessage = '';
  let currentCues = [];
  let activeCueIndex = -1;
  let popupOpen = false;
  let userManualScrollUntil = 0;
  let filterQuery = '';
  let triedWebViewFallbackFor = null;
  let lastCursorSentMs = 0;
  let sttInFlight = false;
  let sttCoveredRanges = []; // Array of [startSec, endSec] already transcribed for currentVideoId

  function isAnyOverlayEnabled() {
    return Boolean(settings.enabled || settings.bilingual);
  }

  function postIpc(payload) {
    if (window.ipc && typeof window.ipc.postMessage === 'function') {
      try {
        window.ipc.postMessage(JSON.stringify(payload));
      } catch (_) {}
    }
  }

  function getWatchVideoId() {
    try {
      const u = new URL(window.location.href);
      if (u.pathname === '/watch') return u.searchParams.get('v');
    } catch (_) {}
    return null;
  }

  function getActiveVideo() {
    return (
      (window.__YT_MAC_GET_ACTIVE_VIDEO__ && window.__YT_MAC_GET_ACTIVE_VIDEO__()) ||
      document.querySelector('#movie_player video.html5-main-video')
    );
  }

  function seekActiveVideo(sec) {
    if (window.__YT_MAC_SEEK_ACTIVE_VIDEO__) {
      window.__YT_MAC_SEEK_ACTIVE_VIDEO__(sec);
      return;
    }
    const p = document.getElementById('movie_player');
    if (p && typeof p.seekTo === 'function') {
      try {
        p.seekTo(sec, true);
        return;
      } catch (_) {}
    }
    const v = getActiveVideo();
    if (v) v.currentTime = sec;
  }

  function formatTimestamp(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    const s = Math.floor(sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (n) => (n < 10 ? '0' + n : '' + n);
    return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
  }

  function hexToRgba(hex, alpha) {
    const clean = (hex || '#000000').replace('#', '');
    const full =
      clean.length === 3
        ? clean
            .split('')
            .map((c) => c + c)
            .join('')
        : clean.padEnd(6, '0').slice(0, 6);
    const num = parseInt(full, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    const a = Math.max(0, Math.min(1, isFinite(alpha) ? alpha : 0.75));
    return `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`;
  }

  function saveSettings() {
    if (window.__YT_MAC_CONFIG__) {
      window.__YT_MAC_CONFIG__.subtitle = Object.assign({}, settings);
      try {
        window.localStorage.setItem(
          '__yt_mac_cfg_override__',
          JSON.stringify({
            bootId: window.__YT_MAC_BOOT_ID__,
            config: window.__YT_MAC_CONFIG__,
          })
        );
      } catch (_) {}
    }
    postIpc({ type: 'subtitle_update_settings', settings });
  }

  function ensureStyles() {
    if (document.getElementById('__yt_mac_vietsub_css__')) return;
    const style = document.createElement('style');
    style.id = '__yt_mac_vietsub_css__';
    style.textContent = `
      /* Hide native YouTube captions while Vietsub is active */
      #movie_player[data-vietsub-active="1"] .ytp-caption-window-container {
        display: none !important;
      }

      /* Player bar Vietsub icon-only button matching YouTube Delhi Modern circular icon chips */
      #__yt_mac_vietsub_btn__,
      #__yt_mac_hybrid_vs_btn__ {
        position: relative;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        vertical-align: top;
        width: 48px !important;
        height: 40px !important;
        padding: 0 !important;
        margin: 0 !important;
        text-indent: 0 !important;
        overflow: visible !important;
        opacity: 1 !important;
        flex-shrink: 0 !important;
        background: transparent !important;
        border: none !important;
        cursor: pointer;
      }
      .__yt_mac_vs_pill__ {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        width: 34px !important;
        height: 34px !important;
        padding: 0 !important;
        border-radius: 999px !important;
        border: none !important;
        background: transparent;
        color: #bdff04;
        line-height: 1;
        pointer-events: none;
        box-sizing: border-box !important;
        transition: background 0.15s ease, color 0.15s ease;
      }
      .__yt_mac_vs_svg__ {
        width: 24px !important;
        height: 14px !important;
        display: block;
        flex-shrink: 0;
      }
      #__yt_mac_vietsub_btn__:hover .__yt_mac_vs_pill__,
      #__yt_mac_hybrid_vs_btn__:hover .__yt_mac_vs_pill__ {
        background: rgba(255, 255, 255, 0.12);
      }
      #__yt_mac_vietsub_btn__.vs-active .__yt_mac_vs_pill__,
      #__yt_mac_hybrid_vs_btn__.vs-active .__yt_mac_vs_pill__ {
        background: #bdff04 !important;
        color: #ffffff !important;
      }
      #__yt_mac_vietsub_btn__.vs-active .__yt_mac_vs_svg__,
      #__yt_mac_hybrid_vs_btn__.vs-active .__yt_mac_vs_svg__ {
        filter: drop-shadow(0 1px 1.5px rgba(0, 0, 0, 0.45));
      }

      /* Independent Draggable Subtitle Overlays inside #movie_player */
      .__yt_mac_sub_overlay__ {
        position: absolute;
        transform: translate(-50%, -50%);
        max-width: 88%;
        z-index: 2147483002;
        pointer-events: auto;
        cursor: grab;
        text-align: center;
        display: none;
        user-select: none;
        touch-action: none;
      }
      .__yt_mac_sub_overlay__.visible {
        display: inline-block;
      }
      .__yt_mac_sub_overlay__.dragging {
        cursor: grabbing;
        outline: 1.5px dashed rgba(189, 255, 4, 0.85);
        outline-offset: 2px;
        border-radius: 8px;
      }
      .__yt_mac_vs_box__ {
        display: inline-block;
        padding: 6px 14px;
        border-radius: 8px;
        line-height: 1.35;
        font-family: "YouTube Noto", Roboto, Arial, Helvetica, sans-serif;
        text-shadow: 0 1px 3px rgba(0, 0, 0, 0.85);
        font-weight: 600;
        max-width: 100%;
        word-wrap: break-word;
      }
      #__yt_mac_origsub_overlay__ .__yt_mac_vs_box__ {
        font-weight: 500;
      }

      /* Settings Popup inside #movie_player */
      #__yt_mac_vietsub_popup__ {
        position: absolute;
        right: 16px;
        bottom: 60px;
        width: 310px;
        max-height: calc(100% - 80px);
        overflow-y: auto;
        background: rgba(24, 24, 24, 0.96);
        backdrop-filter: blur(12px);
        color: #f1f1f1;
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 12px;
        padding: 12px 14px;
        z-index: 2147483005;
        font-family: "YouTube Noto", Roboto, Arial, sans-serif;
        font-size: 13px;
        box-shadow: 0 8px 30px rgba(0, 0, 0, 0.65);
        display: none;
        user-select: none;
      }
      #__yt_mac_vietsub_popup__.open {
        display: block;
      }
      .__yt_mac_vs_hdr__ {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 10px;
        padding-bottom: 8px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.12);
      }
      .__yt_mac_vs_title__ {
        font-weight: 700;
        font-size: 14px;
        color: #fff;
      }
      .__yt_mac_vs_sec_title__ {
        font-size: 11.5px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: #bdff04;
        margin: 10px 0 8px;
        padding-top: 8px;
        border-top: 1px solid rgba(255, 255, 255, 0.1);
      }
      .__yt_mac_vs_close__ {
        background: transparent;
        border: none;
        color: #aaa;
        font-size: 18px;
        line-height: 1;
        cursor: pointer;
        padding: 2px 6px;
        border-radius: 6px;
      }
      .__yt_mac_vs_close__:hover {
        background: rgba(255, 255, 255, 0.12);
        color: #fff;
      }
      .__yt_mac_vs_status__ {
        font-size: 11.5px;
        color: #93c5fd;
        background: rgba(59, 130, 246, 0.14);
        border-radius: 6px;
        padding: 6px 8px;
        margin-bottom: 10px;
        display: none;
      }
      .__yt_mac_vs_status__.show {
        display: block;
      }
      .__yt_mac_vs_row__ {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 9px;
        gap: 8px;
      }
      .__yt_mac_vs_row__:last-child {
        margin-bottom: 0;
      }
      .__yt_mac_vs_swatches__ {
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }
      .__yt_mac_vs_swatch__ {
        width: 17px;
        height: 17px;
        border-radius: 50%;
        border: 1.5px solid rgba(255, 255, 255, 0.45);
        cursor: pointer;
        padding: 0;
      }
      .__yt_mac_vs_color__ {
        width: 24px;
        height: 22px;
        border: none;
        background: transparent;
        cursor: pointer;
        padding: 0;
      }
      .__yt_mac_vs_range__ {
        width: 116px;
        accent-color: #bdff04;
        cursor: pointer;
      }
      .__yt_mac_vs_select__ {
        background: rgba(255, 255, 255, 0.1);
        color: #f5f5f5;
        border: 1px solid rgba(255, 255, 255, 0.2);
        border-radius: 7px;
        padding: 4px 8px;
        font-size: 12px;
        outline: none;
        cursor: pointer;
        max-width: 150px;
      }
      .__yt_mac_vs_select__ option {
        background: #1c1c1e;
        color: #f5f5f5;
      }
      .__yt_mac_vs_toggle__ {
        width: 16px;
        height: 16px;
        accent-color: #bdff04;
        cursor: pointer;
      }
      .__yt_mac_vs_btn_row__ {
        display: flex;
        gap: 6px;
        margin-top: 10px;
      }
      .__yt_mac_vs_action_btn__ {
        flex: 1;
        padding: 8px 8px;
        border-radius: 8px;
        border: 1px solid rgba(255, 255, 255, 0.18);
        background: rgba(255, 255, 255, 0.08);
        color: #fff;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        transition: background 0.15s ease;
      }
      .__yt_mac_vs_action_btn__:hover {
        background: rgba(255, 255, 255, 0.16);
      }
      .__yt_mac_vs_action_btn__.active {
        background: #bdff04;
        border-color: #bdff04;
        color: #111;
      }

      /* Timestamp Transcript Sidebar (Right drawer OR Inline directly below video) */
      #__yt_mac_vietsub_sidebar__ {
        position: fixed;
        top: 56px;
        right: 0;
        bottom: 0;
        width: 360px;
        background: #141414;
        color: #f1f1f1;
        border-left: 1px solid rgba(255, 255, 255, 0.12);
        z-index: 2147482999;
        display: none;
        flex-direction: column;
        font-family: "YouTube Noto", Roboto, Arial, sans-serif;
        box-shadow: -6px 0 24px rgba(0, 0, 0, 0.45);
      }
      #__yt_mac_vietsub_sidebar__.dock-below {
        position: relative;
        top: auto;
        right: auto;
        bottom: auto;
        width: 100%;
        height: 290px;
        margin: 12px 0 14px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 12px;
        overflow: hidden;
        z-index: 5;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
      }
      /* When docked below video: subtitle list on top, search + title bar at bottom */
      #__yt_mac_vietsub_sidebar__.dock-below .__yt_mac_sb_list__ {
        order: 1;
      }
      #__yt_mac_vietsub_sidebar__.dock-below .__yt_mac_sb_search_wrap__ {
        order: 2;
        border-bottom: none;
        border-top: 1px solid rgba(255, 255, 255, 0.08);
      }
      #__yt_mac_vietsub_sidebar__.dock-below .__yt_mac_sb_header__ {
        order: 3;
        border-bottom: none;
        border-top: 1px solid rgba(255, 255, 255, 0.12);
      }
      #__yt_mac_vietsub_sidebar__.open {
        display: flex;
      }
      :fullscreen #__yt_mac_vietsub_sidebar__,
      :-webkit-full-screen #__yt_mac_vietsub_sidebar__ {
        display: none !important;
      }
      .__yt_mac_sb_header__ {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 10px 12px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.12);
        background: #1b1b1b;
      }
      .__yt_mac_sb_hdr_actions__ {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .__yt_mac_sb_bi_btn__ {
        padding: 4px 8px;
        border-radius: 6px;
        border: 1px solid rgba(255, 255, 255, 0.22);
        background: rgba(255, 255, 255, 0.08);
        color: #ddd;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .__yt_mac_sb_bi_btn__.active {
        background: #bdff04;
        border-color: #bdff04;
        color: #111;
      }
      .__yt_mac_sb_swap_btn__ {
        width: 28px;
        height: 24px;
        border-radius: 6px;
        border: 1px solid rgba(255, 255, 255, 0.22);
        background: rgba(255, 255, 255, 0.08);
        color: #ddd;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        transition: all 0.15s ease;
      }
      .__yt_mac_sb_swap_btn__:hover {
        background: rgba(255, 255, 255, 0.18);
        color: #fff;
      }
      .__yt_mac_sb_swap_btn__.active {
        background: #bdff04;
        border-color: #bdff04;
        color: #111;
      }
      .__yt_mac_sb_search_wrap__ {
        padding: 8px 12px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        display: flex;
        gap: 6px;
        align-items: center;
      }
      .__yt_mac_sb_search__ {
        flex: 1;
        background: #242424;
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 8px;
        color: #fff;
        padding: 6px 10px;
        font-size: 12.5px;
        outline: none;
      }
      .__yt_mac_sb_search__:focus {
        border-color: #bdff04;
      }
      .__yt_mac_sb_sync_btn__ {
        background: #bdff04;
        color: #111;
        border: none;
        border-radius: 8px;
        padding: 6px 9px;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        display: none;
        white-space: nowrap;
      }
      .__yt_mac_sb_sync_btn__.show {
        display: inline-block;
      }
      .__yt_mac_sb_list__ {
        position: relative;
        flex: 1;
        overflow-y: auto;
        padding: 6px 8px 24px;
      }
      .__yt_mac_sb_empty__ {
        padding: 20px 14px;
        color: #aaa;
        font-size: 13px;
        text-align: center;
        line-height: 1.5;
      }
      .__yt_mac_sb_item__ {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        padding: 8px 10px;
        border-radius: 8px;
        cursor: default;
        border-left: 3px solid transparent;
        transition: background 0.12s ease;
        margin-bottom: 2px;
      }
      .__yt_mac_sb_item__:hover {
        background: rgba(255, 255, 255, 0.06);
      }
      .__yt_mac_sb_item__.active {
        background: rgba(189, 255, 4, 0.14);
        border-left-color: #bdff04;
      }
      .__yt_mac_sb_ts__ {
        font-size: 11.5px;
        font-weight: 600;
        color: #93c5fd;
        background: rgba(96, 165, 250, 0.14);
        padding: 2px 6px;
        border-radius: 4px;
        height: fit-content;
        white-space: nowrap;
        flex-shrink: 0;
        margin-top: 2px;
        user-select: none;
      }
      .__yt_mac_sb_item__.active .__yt_mac_sb_ts__ {
        color: #111;
        background: #bdff04;
      }
      .__yt_mac_sb_texts__ {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
        flex: 1;
        user-select: text;
        cursor: text;
      }
      .__yt_mac_sb_jump_btn__ {
        width: 26px;
        height: 26px;
        border-radius: 6px;
        border: none;
        background: rgba(255, 255, 255, 0.08);
        color: #bbb;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        align-self: center;
        padding: 0;
        opacity: 0.72;
        transition: background 0.12s ease, color 0.12s ease, opacity 0.12s ease;
      }
      .__yt_mac_sb_item__:hover .__yt_mac_sb_jump_btn__ {
        opacity: 1;
      }
      .__yt_mac_sb_jump_btn__:hover {
        background: #bdff04;
        color: #111;
        opacity: 1;
      }
      .__yt_mac_sb_export_wrap__ {
        position: relative;
        display: inline-flex;
      }
      .__yt_mac_sb_export_menu__ {
        position: absolute;
        right: 0;
        top: 30px;
        min-width: 140px;
        background: #222;
        border: 1px solid rgba(255, 255, 255, 0.16);
        border-radius: 8px;
        padding: 4px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
        display: none;
        flex-direction: column;
        gap: 2px;
        z-index: 20;
      }
      #__yt_mac_vietsub_sidebar__.dock-below .__yt_mac_sb_export_menu__ {
        top: auto;
        bottom: 30px;
      }
      .__yt_mac_sb_export_menu__.open {
        display: flex;
      }
      .__yt_mac_sb_export_opt__ {
        background: transparent;
        border: none;
        color: #eee;
        text-align: left;
        padding: 7px 10px;
        border-radius: 6px;
        font-size: 12px;
        cursor: pointer;
        white-space: nowrap;
      }
      .__yt_mac_sb_export_opt__:hover {
        background: rgba(189, 255, 4, 0.18);
        color: #bdff04;
      }
      .__yt_mac_sb_toast__ {
        position: absolute;
        left: 10px;
        right: 10px;
        bottom: 10px;
        background: rgba(20, 20, 20, 0.95);
        border: 1px solid rgba(189, 255, 4, 0.5);
        color: #bdff04;
        font-size: 11.5px;
        padding: 7px 10px;
        border-radius: 8px;
        z-index: 30;
        display: none;
        word-break: break-all;
      }
      .__yt_mac_sb_toast__.show {
        display: block;
      }
      .__yt_mac_sb_vi__ {
        font-size: 13.5px;
        line-height: 1.4;
        color: #f5f5f5;
      }
      .__yt_mac_sb_orig__ {
        font-size: 11.5px;
        line-height: 1.35;
        color: #a3a3a3;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // Clamp normalized (xPct, yPct) strictly within #movie_player bounds so subtitle never leaves video
  function applyClampedPosition(el, xPct, yPct) {
    const player = document.getElementById('movie_player');
    if (!player || !el) return { xPct, yPct };
    const pRect = player.getBoundingClientRect();
    if (pRect.width <= 0 || pRect.height <= 0) {
      el.style.left = `${xPct}%`;
      el.style.top = `${yPct}%`;
      return { xPct, yPct };
    }
    const eRect = el.getBoundingClientRect();
    const halfW = Math.min(eRect.width / 2, pRect.width / 2);
    const halfH = Math.min(eRect.height / 2, pRect.height / 2);
    const px = Math.max(halfW + 4, Math.min(pRect.width - halfW - 4, (xPct / 100) * pRect.width));
    const py = Math.max(halfH + 4, Math.min(pRect.height - halfH - 4, (yPct / 100) * pRect.height));
    const clampedX = (px / pRect.width) * 100;
    const clampedY = (py / pRect.height) * 100;
    el.style.left = `${clampedX.toFixed(2)}%`;
    el.style.top = `${clampedY.toFixed(2)}%`;
    return { xPct: clampedX, yPct: clampedY };
  }

  function makeDraggable(el, xKey, yKey) {
    let dragging = false;
    let startClientX = 0;
    let startClientY = 0;
    let startCenterX = 0;
    let startCenterY = 0;

    el.addEventListener('click', (e) => e.stopPropagation());
    el.addEventListener('dblclick', (e) => e.stopPropagation());

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const player = document.getElementById('movie_player');
      if (!player) return;
      e.preventDefault();
      e.stopPropagation();

      const pRect = player.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      dragging = true;
      startClientX = e.clientX;
      startClientY = e.clientY;
      startCenterX = eRect.left - pRect.left + eRect.width / 2;
      startCenterY = eRect.top - pRect.top + eRect.height / 2;
      el.classList.add('dragging');
      try {
        el.setPointerCapture(e.pointerId);
      } catch (_) {}
    });

    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const player = document.getElementById('movie_player');
      if (!player) return;
      e.preventDefault();
      e.stopPropagation();

      const pRect = player.getBoundingClientRect();
      if (pRect.width <= 0 || pRect.height <= 0) return;
      const eRect = el.getBoundingClientRect();
      const halfW = Math.min(eRect.width / 2, pRect.width / 2);
      const halfH = Math.min(eRect.height / 2, pRect.height / 2);

      const rawX = startCenterX + (e.clientX - startClientX);
      const rawY = startCenterY + (e.clientY - startClientY);
      const clampedPxX = Math.max(halfW + 4, Math.min(pRect.width - halfW - 4, rawX));
      const clampedPxY = Math.max(halfH + 4, Math.min(pRect.height - halfH - 4, rawY));

      settings[xKey] = (clampedPxX / pRect.width) * 100;
      settings[yKey] = (clampedPxY / pRect.height) * 100;
      el.style.left = `${settings[xKey].toFixed(2)}%`;
      el.style.top = `${settings[yKey].toFixed(2)}%`;
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      el.classList.remove('dragging');
      try {
        el.releasePointerCapture(e.pointerId);
      } catch (_) {}
      saveSettings();
    };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
  }

  function applyOverlayStyles() {
    const viOv = document.getElementById('__yt_mac_vietsub_overlay__');
    const viBox = document.getElementById('__yt_mac_vietsub_box__');
    if (viBox) {
      viBox.style.backgroundColor = hexToRgba(settings.bg_color, settings.bg_opacity);
      viBox.style.color = settings.text_color;
      viBox.style.fontSize = `${settings.font_size}px`;
    }
    if (viOv) {
      applyClampedPosition(viOv, settings.vi_x_pct, settings.vi_y_pct);
      if (!settings.enabled) {
        viOv.classList.remove('visible');
      }
    }

    const origOv = document.getElementById('__yt_mac_origsub_overlay__');
    const origBox = document.getElementById('__yt_mac_origsub_box__');
    if (origBox) {
      origBox.style.backgroundColor = hexToRgba(settings.orig_bg_color, settings.orig_bg_opacity);
      origBox.style.color = settings.orig_text_color;
      origBox.style.fontSize = `${settings.orig_font_size}px`;
    }
    if (origOv) {
      applyClampedPosition(origOv, settings.orig_x_pct, settings.orig_y_pct);
      if (!settings.bilingual) {
        origOv.classList.remove('visible');
      }
    }

    const viSec = document.getElementById('__yt_mac_vs_vi_section__');
    if (viSec) {
      viSec.style.display = settings.enabled ? 'block' : 'none';
    }
    const origSec = document.getElementById('__yt_mac_vs_orig_section__');
    if (origSec) {
      origSec.style.display = settings.bilingual ? 'block' : 'none';
    }

    const anyOn = isAnyOverlayEnabled();
    const player = document.getElementById('movie_player');
    if (player) {
      if (anyOn) player.setAttribute('data-vietsub-active', '1');
      else player.removeAttribute('data-vietsub-active');
    }
    const btn = document.getElementById('__yt_mac_vietsub_btn__');
    if (btn) btn.classList.toggle('vs-active', anyOn);
    const hybridBtn = document.getElementById('__yt_mac_hybrid_vs_btn__');
    if (hybridBtn) hybridBtn.classList.toggle('vs-active', anyOn);
  }

  function updateStatusUi() {
    const st = document.getElementById('__yt_mac_vietsub_status__');
    if (st) {
      if (currentMessage) {
        st.textContent = currentMessage;
        st.classList.add('show');
      } else {
        st.textContent = '';
        st.classList.remove('show');
      }
    }
  }

  function ensureOverlays() {
    const player = document.getElementById('movie_player');
    if (!player) return { viOv: null, origOv: null };

    let viOv = document.getElementById('__yt_mac_vietsub_overlay__');
    if (!viOv) {
      viOv = document.createElement('div');
      viOv.id = '__yt_mac_vietsub_overlay__';
      viOv.className = '__yt_mac_sub_overlay__';
      viOv.title = 'Kéo thả để di chuyển phụ đề dịch';
      const box = document.createElement('div');
      box.id = '__yt_mac_vietsub_box__';
      box.className = '__yt_mac_vs_box__';
      viOv.appendChild(box);
      makeDraggable(viOv, 'vi_x_pct', 'vi_y_pct');
      player.appendChild(viOv);
    } else if (viOv.parentNode !== player) {
      player.appendChild(viOv);
    }

    let origOv = document.getElementById('__yt_mac_origsub_overlay__');
    if (!origOv) {
      origOv = document.createElement('div');
      origOv.id = '__yt_mac_origsub_overlay__';
      origOv.className = '__yt_mac_sub_overlay__';
      origOv.title = 'Kéo thả để di chuyển phụ đề gốc';
      const box = document.createElement('div');
      box.id = '__yt_mac_origsub_box__';
      box.className = '__yt_mac_vs_box__';
      origOv.appendChild(box);
      makeDraggable(origOv, 'orig_x_pct', 'orig_y_pct');
      player.appendChild(origOv);
    } else if (origOv.parentNode !== player) {
      player.appendChild(origOv);
    }

    applyOverlayStyles();
    return { viOv, origOv };
  }

  function buildStyleControlsSection(prefix, colorKey, sizeKey, bgColorKey, bgOpacityKey, minSize, maxSize) {
    const wrap = document.createElement('div');

    // Text color + quick swatches
    const tcRow = document.createElement('div');
    tcRow.className = '__yt_mac_vs_row__';
    const tcLbl = document.createElement('span');
    tcLbl.textContent = `${prefix}Màu chữ`;
    const tcWrap = document.createElement('div');
    tcWrap.className = '__yt_mac_vs_swatches__';
    const tcInput = document.createElement('input');
    tcInput.type = 'color';
    tcInput.className = '__yt_mac_vs_color__';
    tcInput.value = settings[colorKey];
    tcInput.addEventListener('input', () => {
      settings[colorKey] = tcInput.value;
      applyOverlayStyles();
      saveSettings();
    });
    for (const hex of ['#FFFFFF', '#FFE066', '#67E8F9', '#BDFF04']) {
      const sw = document.createElement('button');
      sw.className = '__yt_mac_vs_swatch__';
      sw.style.background = hex;
      sw.title = hex;
      sw.addEventListener('click', () => {
        settings[colorKey] = hex;
        tcInput.value = hex;
        applyOverlayStyles();
        saveSettings();
      });
      tcWrap.appendChild(sw);
    }
    tcWrap.appendChild(tcInput);
    tcRow.append(tcLbl, tcWrap);

    // Font size
    const fsRow = document.createElement('div');
    fsRow.className = '__yt_mac_vs_row__';
    const fsLbl = document.createElement('span');
    fsLbl.textContent = `${prefix}Cỡ chữ (${settings[sizeKey]}px)`;
    const fsInput = document.createElement('input');
    fsInput.type = 'range';
    fsInput.min = String(minSize);
    fsInput.max = String(maxSize);
    fsInput.step = '1';
    fsInput.className = '__yt_mac_vs_range__';
    fsInput.value = String(settings[sizeKey]);
    fsInput.addEventListener('input', () => {
      settings[sizeKey] = parseInt(fsInput.value, 10) || minSize;
      fsLbl.textContent = `${prefix}Cỡ chữ (${settings[sizeKey]}px)`;
      applyOverlayStyles();
      saveSettings();
    });
    fsRow.append(fsLbl, fsInput);

    // Background color
    const bgRow = document.createElement('div');
    bgRow.className = '__yt_mac_vs_row__';
    const bgLbl = document.createElement('span');
    bgLbl.textContent = `${prefix}Màu nền`;
    const bgInput = document.createElement('input');
    bgInput.type = 'color';
    bgInput.className = '__yt_mac_vs_color__';
    bgInput.value = settings[bgColorKey];
    bgInput.addEventListener('input', () => {
      settings[bgColorKey] = bgInput.value;
      applyOverlayStyles();
      saveSettings();
    });
    bgRow.append(bgLbl, bgInput);

    // Background opacity
    const opRow = document.createElement('div');
    opRow.className = '__yt_mac_vs_row__';
    const opPct = Math.round(settings[bgOpacityKey] * 100);
    const opLbl = document.createElement('span');
    opLbl.textContent = `${prefix}Độ mờ nền (${opPct}%)`;
    const opInput = document.createElement('input');
    opInput.type = 'range';
    opInput.min = '0';
    opInput.max = '100';
    opInput.step = '5';
    opInput.className = '__yt_mac_vs_range__';
    opInput.value = String(opPct);
    opInput.addEventListener('input', () => {
      const v = parseInt(opInput.value, 10);
      settings[bgOpacityKey] = isFinite(v) ? v / 100 : 0.75;
      opLbl.textContent = `${prefix}Độ mờ nền (${Math.round(settings[bgOpacityKey] * 100)}%)`;
      applyOverlayStyles();
      saveSettings();
    });
    opRow.append(opLbl, opInput);

    wrap.append(tcRow, fsRow, bgRow, opRow);
    return wrap;
  }

  function ensurePopup() {
    const player = document.getElementById('movie_player');
    if (!player) return null;

    let popup = document.getElementById('__yt_mac_vietsub_popup__');
    if (!popup) {
      popup = document.createElement('div');
      popup.id = '__yt_mac_vietsub_popup__';
      popup.addEventListener('click', (e) => e.stopPropagation());
      popup.addEventListener('mousedown', (e) => e.stopPropagation());

      const hdr = document.createElement('div');
      hdr.className = '__yt_mac_vs_hdr__';
      const title = document.createElement('span');
      title.className = '__yt_mac_vs_title__';
      title.textContent = 'Cấu hình phụ đề dịch';
      const closeBtn = document.createElement('button');
      closeBtn.className = '__yt_mac_vs_close__';
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', () => {
        popupOpen = false;
        popup.classList.remove('open');
      });
      hdr.append(title, closeBtn);

      const status = document.createElement('div');
      status.id = '__yt_mac_vietsub_status__';
      status.className = '__yt_mac_vs_status__';

      // Enable Translated subtitle toggle (independent of Original subtitle)
      const enableRow = document.createElement('div');
      enableRow.className = '__yt_mac_vs_row__';
      const enableLbl = document.createElement('label');
      enableLbl.textContent = 'Hiện phụ đề dịch';
      const enableChk = document.createElement('input');
      enableChk.id = '__yt_mac_vs_chk_enabled__';
      enableChk.type = 'checkbox';
      enableChk.className = '__yt_mac_vs_toggle__';
      enableChk.checked = settings.enabled;
      enableChk.addEventListener('change', () => {
        settings.enabled = enableChk.checked;
        saveSettings();
        applyOverlayStyles();
        if (settings.enabled) {
          requestSubtitlesForCurrentVideo(false);
        }
      });
      enableRow.append(enableLbl, enableChk);

      // Source language selector (dynamic per video; defaults to "Auto detect")
      const srcLangRow = document.createElement('div');
      srcLangRow.className = '__yt_mac_vs_row__';
      const srcLangLbl = document.createElement('label');
      srcLangLbl.textContent = 'Ngôn ngữ nguồn';
      const srcLangSel = document.createElement('select');
      srcLangSel.id = '__yt_mac_vs_source_lang__';
      srcLangSel.className = '__yt_mac_vs_select__';
      srcLangSel.addEventListener('change', () => {
        currentSourceOverride = srcLangSel.value || 'auto';
        if (isAnyOverlayEnabled() || settings.sidebar_open) {
          requestSubtitlesForCurrentVideo(true);
        }
      });
      srcLangRow.append(srcLangLbl, srcLangSel);

      // Target language selector (default: Vietnamese)
      const langRow = document.createElement('div');
      langRow.className = '__yt_mac_vs_row__';
      const langLbl = document.createElement('label');
      langLbl.textContent = 'Ngôn ngữ đích';
      const langSel = document.createElement('select');
      langSel.id = '__yt_mac_vs_target_lang__';
      langSel.className = '__yt_mac_vs_select__';
      for (const item of TARGET_LANGUAGES) {
        const opt = document.createElement('option');
        opt.value = item.code;
        opt.textContent = item.label;
        langSel.appendChild(opt);
      }
      langSel.value = settings.target_lang || 'vi';
      langSel.addEventListener('change', () => {
        settings.target_lang = langSel.value || 'vi';
        saveSettings();
        if (isAnyOverlayEnabled() || settings.sidebar_open) {
          requestSubtitlesForCurrentVideo(true);
        }
      });
      langRow.append(langLbl, langSel);

      // Independent Original subtitle toggle
      const biRow = document.createElement('div');
      biRow.className = '__yt_mac_vs_row__';
      const biLbl = document.createElement('label');
      biLbl.textContent = 'Hiện phụ đề gốc';
      const biChk = document.createElement('input');
      biChk.id = '__yt_mac_vs_chk_bilingual__';
      biChk.type = 'checkbox';
      biChk.className = '__yt_mac_vs_toggle__';
      biChk.checked = settings.bilingual;
      biChk.addEventListener('change', () => {
        settings.bilingual = biChk.checked;
        saveSettings();
        applyOverlayStyles();
        if (settings.bilingual) {
          requestSubtitlesForCurrentVideo(false);
        }
      });
      biRow.append(biLbl, biChk);

      // Translated subtitle style section (visible when Translated subtitle is ON)
      const viSec = document.createElement('div');
      viSec.id = '__yt_mac_vs_vi_section__';
      viSec.style.display = settings.enabled ? 'block' : 'none';
      const viTitle = document.createElement('div');
      viTitle.className = '__yt_mac_vs_sec_title__';
      viTitle.textContent = 'Phụ đề dịch (kéo thả trên video)';
      const viStyleSec = buildStyleControlsSection('', 'text_color', 'font_size', 'bg_color', 'bg_opacity', 14, 42);
      viSec.append(viTitle, viStyleSec);

      // Original subtitle style section (visible when Original subtitle is ON)
      const origSec = document.createElement('div');
      origSec.id = '__yt_mac_vs_orig_section__';
      origSec.style.display = settings.bilingual ? 'block' : 'none';
      const origTitle = document.createElement('div');
      origTitle.className = '__yt_mac_vs_sec_title__';
      origTitle.textContent = 'Phụ đề gốc (kéo thả độc lập)';
      const origStyleSec = buildStyleControlsSection(
        '',
        'orig_text_color',
        'orig_font_size',
        'orig_bg_color',
        'orig_bg_opacity',
        12,
        36
      );
      origSec.append(origTitle, origStyleSec);

      // Action buttons: Sidebar toggle + Reset positions
      const btnRow = document.createElement('div');
      btnRow.className = '__yt_mac_vs_btn_row__';

      const sbBtn = document.createElement('button');
      sbBtn.id = '__yt_mac_vs_sidebar_btn__';
      sbBtn.className = '__yt_mac_vs_action_btn__';
      const syncSbBtn = () => {
        sbBtn.textContent = settings.sidebar_open ? 'Đóng Sidebar' : 'Mở Sidebar';
        sbBtn.classList.toggle('active', Boolean(settings.sidebar_open));
      };
      syncSbBtn();
      sbBtn.addEventListener('click', () => {
        settings.sidebar_open = !settings.sidebar_open;
        if (settings.sidebar_open) {
          requestSubtitlesForCurrentVideo(false);
        }
        saveSettings();
        syncSbBtn();
        syncSidebarVisibility();
      });

      const resetPosBtn = document.createElement('button');
      resetPosBtn.className = '__yt_mac_vs_action_btn__';
      resetPosBtn.textContent = 'Đặt lại vị trí';
      resetPosBtn.addEventListener('click', () => {
        settings.vi_x_pct = 50;
        settings.vi_y_pct = 86;
        settings.orig_x_pct = 50;
        settings.orig_y_pct = 75;
        applyOverlayStyles();
        saveSettings();
      });

      btnRow.append(sbBtn, resetPosBtn);

      popup.append(hdr, status, biRow, srcLangRow, enableRow, langRow, origSec, viSec, btnRow);
      player.appendChild(popup);
      updateSourceLangDropdown();
      updateStatusUi();
    } else if (popup.parentNode !== player) {
      player.appendChild(popup);
    }
    return popup;
  }

  function ensureSidebar() {
    if (!document.body) return null;
    let sb = document.getElementById('__yt_mac_vietsub_sidebar__');
    if (!sb) {
      sb = document.createElement('aside');
      sb.id = '__yt_mac_vietsub_sidebar__';

      const hdr = document.createElement('div');
      hdr.className = '__yt_mac_sb_header__';
      const title = document.createElement('span');
      title.className = '__yt_mac_vs_title__';
      title.textContent = 'TubeNoad';

      const actions = document.createElement('div');
      actions.className = '__yt_mac_sb_hdr_actions__';

      // Dedicated independent Bilingual toggle on Sidebar
      const sbBiBtn = document.createElement('button');
      sbBiBtn.id = '__yt_mac_sb_bi_btn__';
      sbBiBtn.className = '__yt_mac_sb_bi_btn__';
      sbBiBtn.textContent = 'Song ngữ';
      sbBiBtn.title = 'Bật/tắt hiển thị câu gốc trên Sidebar';
      sbBiBtn.classList.toggle('active', Boolean(settings.sidebar_bilingual));
      sbBiBtn.addEventListener('click', () => {
        settings.sidebar_bilingual = !settings.sidebar_bilingual;
        sbBiBtn.classList.toggle('active', Boolean(settings.sidebar_bilingual));
        saveSettings();
        renderSidebarItems();
      });

      // Dedicated Switch icon button on Sidebar: swap highlighted primary line (Translated <-> Original)
      const sbSwapBtn = document.createElement('button');
      sbSwapBtn.id = '__yt_mac_sb_swap_btn__';
      sbSwapBtn.className = '__yt_mac_sb_swap_btn__';
      const swapSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      swapSvg.setAttribute('viewBox', '0 0 24 24');
      swapSvg.setAttribute('width', '15');
      swapSvg.setAttribute('height', '15');
      const swapPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      swapPath.setAttribute('fill', 'currentColor');
      swapPath.setAttribute('d', 'M16 17.01V10h-2v7.01h-3L15 21l4-3.99h-3zM9 3L5 6.99h3V14h2V6.99h3L9 3z');
      swapSvg.appendChild(swapPath);
      sbSwapBtn.appendChild(swapSvg);
      const syncSwapUi = () => {
        sbSwapBtn.classList.toggle('active', Boolean(settings.sidebar_highlight_orig));
        sbSwapBtn.title = settings.sidebar_highlight_orig
          ? 'Đang nổi bật: Phụ đề gốc (bấm để đổi sang bản dịch)'
          : 'Đang nổi bật: Bản dịch (bấm để đổi sang phụ đề gốc)';
      };
      syncSwapUi();
      sbSwapBtn.addEventListener('click', () => {
        settings.sidebar_highlight_orig = !settings.sidebar_highlight_orig;
        syncSwapUi();
        saveSettings();
        renderSidebarItems();
      });

      // Dock Position Switch icon button: Right drawer <-> Below video
      const sbDockBtn = document.createElement('button');
      sbDockBtn.id = '__yt_mac_sb_dock_btn__';
      sbDockBtn.className = '__yt_mac_sb_swap_btn__';
      const dockSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      dockSvg.setAttribute('viewBox', '0 0 24 24');
      dockSvg.setAttribute('width', '15');
      dockSvg.setAttribute('height', '15');
      const dockPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      dockPath.setAttribute('fill', 'currentColor');
      dockSvg.appendChild(dockPath);
      sbDockBtn.appendChild(dockSvg);
      const syncDockUi = () => {
        const isBelow = settings.sidebar_position === 'below';
        sbDockBtn.classList.toggle('active', isBelow);
        // Layout icon: dock-bottom vs dock-right
        dockPath.setAttribute(
          'd',
          isBelow
            ? 'M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 11H5V5h14v9z'
            : 'M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-5 16H5V5h9v14z'
        );
        sbDockBtn.title = isBelow
          ? 'Vị trí: Bên dưới video (bấm để chuyển sang bên phải)'
          : 'Vị trí: Bên phải (bấm để chuyển xuống dưới video)';
      };
      syncDockUi();
      sbDockBtn.addEventListener('click', () => {
        settings.sidebar_position = settings.sidebar_position === 'below' ? 'right' : 'below';
        syncDockUi();
        saveSettings();
        syncSidebarVisibility();
      });

      // Export Subtitles button + dropdown (.srt / .vtt / .txt)
      const exportWrap = document.createElement('div');
      exportWrap.className = '__yt_mac_sb_export_wrap__';

      const exportBtn = document.createElement('button');
      exportBtn.id = '__yt_mac_sb_export_btn__';
      exportBtn.className = '__yt_mac_sb_swap_btn__';
      exportBtn.title = 'Xuất phụ đề (.srt / .vtt / .txt)';
      const expSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      expSvg.setAttribute('viewBox', '0 0 24 24');
      expSvg.setAttribute('width', '15');
      expSvg.setAttribute('height', '15');
      const expPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      expPath.setAttribute('fill', 'currentColor');
      expPath.setAttribute('d', 'M5 20h14v-2H5v2zm7-18v10.17l3.59-3.58L17 10l-5 5-5-5 1.41-1.41L11 12.17V2h1z');
      expSvg.appendChild(expPath);
      exportBtn.appendChild(expSvg);

      const exportMenu = document.createElement('div');
      exportMenu.id = '__yt_mac_sb_export_menu__';
      exportMenu.className = '__yt_mac_sb_export_menu__';

      const exportFormats = [
        { fmt: 'srt', label: 'Xuất file .SRT' },
        { fmt: 'vtt', label: 'Xuất file .VTT' },
        { fmt: 'txt', label: 'Xuất file .TXT' },
      ];
      for (const item of exportFormats) {
        const opt = document.createElement('button');
        opt.className = '__yt_mac_sb_export_opt__';
        opt.textContent = item.label;
        opt.addEventListener('click', (e) => {
          e.stopPropagation();
          exportMenu.classList.remove('open');
          exportSubtitles(item.fmt);
        });
        exportMenu.appendChild(opt);
      }

      exportBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        exportMenu.classList.toggle('open');
      });
      exportWrap.append(exportBtn, exportMenu);

      const closeBtn = document.createElement('button');
      closeBtn.className = '__yt_mac_vs_close__';
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', () => {
        settings.sidebar_open = false;
        saveSettings();
        syncSidebarVisibility();
        const langSel = document.getElementById('__yt_mac_vs_target_lang__');
    if (langSel) langSel.value = settings.target_lang || 'vi';
    const sbBtn = document.getElementById('__yt_mac_vs_sidebar_btn__');
        if (sbBtn) {
          sbBtn.textContent = 'Mở Sidebar';
          sbBtn.classList.remove('active');
        }
      });

      actions.append(sbBiBtn, sbSwapBtn, sbDockBtn, exportWrap, closeBtn);
      hdr.append(title, actions);

      const searchWrap = document.createElement('div');
      searchWrap.className = '__yt_mac_sb_search_wrap__';
      const searchInput = document.createElement('input');
      searchInput.type = 'text';
      searchInput.className = '__yt_mac_sb_search__';
      searchInput.placeholder = 'Tìm trong phụ đề...';
      searchInput.addEventListener('input', () => {
        filterQuery = (searchInput.value || '').trim().toLowerCase();
        renderSidebarItems();
      });
      const syncBtn = document.createElement('button');
      syncBtn.id = '__yt_mac_sb_sync_btn__';
      syncBtn.className = '__yt_mac_sb_sync_btn__';
      syncBtn.textContent = 'Đang phát';
      syncBtn.addEventListener('click', () => {
        userManualScrollUntil = 0;
        syncBtn.classList.remove('show');
        scrollActiveSidebarCue(true);
      });
      searchWrap.append(searchInput, syncBtn);

      const list = document.createElement('div');
      list.id = '__yt_mac_sb_list__';
      list.className = '__yt_mac_sb_list__';
      list.addEventListener(
        'wheel',
        () => {
          userManualScrollUntil = Date.now() + 5000;
          syncBtn.classList.add('show');
        },
        { passive: true }
      );

      const sbToast = document.createElement('div');
      sbToast.id = '__yt_mac_sb_toast__';
      sbToast.className = '__yt_mac_sb_toast__';

      sb.append(hdr, searchWrap, list, sbToast);
      document.body.appendChild(sb);
    }
    return sb;
  }

  let sbToastTimer = null;
  function showSidebarToast(msg) {
    const el = document.getElementById('__yt_mac_sb_toast__');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (sbToastTimer) clearTimeout(sbToastTimer);
    sbToastTimer = setTimeout(() => {
      el.classList.remove('show');
    }, 3600);
  }

  window.__YT_MAC_SUBTITLE_EXPORT_DONE__ = function (ok, message) {
    showSidebarToast(message || (ok ? 'Đã xuất phụ đề!' : 'Xuất phụ đề thất bại'));
  };

  function formatSrtTime(sec, comma) {
    const msTotal = Math.max(0, Math.round((isFinite(sec) ? sec : 0) * 1000));
    const h = Math.floor(msTotal / 3600000);
    const m = Math.floor((msTotal % 3600000) / 60000);
    const s = Math.floor((msTotal % 60000) / 1000);
    const ms = msTotal % 1000;
    const p2 = (n) => String(n).padStart(2, '0');
    const p3 = (n) => String(n).padStart(3, '0');
    return `${p2(h)}:${p2(m)}:${p2(s)}${comma ? ',' : '.'}${p3(ms)}`;
  }

  function exportSubtitles(fmt) {
    if (!currentCues.length) {
      showSidebarToast('Chưa có phụ đề để xuất.');
      return;
    }
    const vid = currentVideoId || getWatchVideoId() || 'video';
    const lines = [];
    if (fmt === 'vtt') {
      lines.push('WEBVTT', '');
    }

    for (let i = 0; i < currentCues.length; i++) {
      const cue = currentCues[i];
      const origText = cleanSubtitleText(cue.original);
      const viText = cleanSubtitleText(cue.translated) || origText;
      const primary = settings.sidebar_highlight_orig ? (origText || viText) : viText;
      const secondary = settings.sidebar_highlight_orig ? viText : origText;
      const cueLines = [primary];
      if (settings.sidebar_bilingual && secondary && secondary !== primary) {
        cueLines.push(secondary);
      }

      if (fmt === 'srt') {
        lines.push(
          String(i + 1),
          `${formatSrtTime(cue.start_sec, true)} --> ${formatSrtTime(cue.end_sec, true)}`,
          ...cueLines,
          ''
        );
      } else if (fmt === 'vtt') {
        lines.push(
          `${formatSrtTime(cue.start_sec, false)} --> ${formatSrtTime(cue.end_sec, false)}`,
          ...cueLines,
          ''
        );
      } else {
        lines.push(`[${formatTimestamp(cue.start_sec)}] ${cueLines.join(' | ')}`);
      }
    }

    postIpc({
      type: 'subtitle_export',
      filename: `TubeNoad_${vid}.${fmt}`,
      content: lines.join('\n'),
    });
  }

  function syncSidebarVisibility() {
    const sb = ensureSidebar();
    if (!sb) return;
    const isWatch = Boolean(getWatchVideoId());
    const wantBelow = settings.sidebar_position === 'below';
    if (wantBelow && isWatch) {
      const belowHost =
        document.querySelector('ytd-watch-flexy #below') ||
        document.getElementById('below');
      if (belowHost) {
        if (sb.parentNode !== belowHost) {
          belowHost.insertBefore(sb, belowHost.firstChild);
        }
        sb.classList.add('dock-below');
      } else {
        if (sb.parentNode !== document.body) document.body.appendChild(sb);
        sb.classList.remove('dock-below');
      }
    } else {
      if (sb.parentNode !== document.body) document.body.appendChild(sb);
      sb.classList.remove('dock-below');
    }

    sb.classList.toggle('open', Boolean(settings.sidebar_open && isWatch));
    if (settings.sidebar_open && isWatch) {
      requestSubtitlesForCurrentVideo(false);
      renderSidebarItems();
      scrollActiveSidebarCue(true);
    }
  }

  function cleanSubtitleText(text) {
    if (!text) return '';
    return String(text)
      .replace(/&gt;&gt;/gi, ' ')
      .replace(/>>+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function renderSidebarItems() {
    const list = document.getElementById('__yt_mac_sb_list__');
    if (!list) return;
    while (list.firstChild) list.removeChild(list.firstChild);

    if (!currentCues.length) {
      const empty = document.createElement('div');
      empty.className = '__yt_mac_sb_empty__';
      empty.textContent =
        currentMessage ||
        (settings.enabled
          ? 'Đang chuẩn bị phụ đề...'
          : 'Bật phụ đề dịch để tải phụ đề cho video này.');
      list.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (let i = 0; i < currentCues.length; i++) {
      const cue = currentCues[i];
      const origText = cleanSubtitleText(cue.original);
      const viText = cleanSubtitleText(cue.translated) || origText;
      if (filterQuery) {
        const hay = `${viText} ${origText}`.toLowerCase();
        if (!hay.includes(filterQuery)) continue;
      }

      const row = document.createElement('div');
      row.className = '__yt_mac_sb_item__';
      row.dataset.cueIndex = String(i);
      if (i === activeCueIndex) row.classList.add('active');

      const ts = document.createElement('span');
      ts.className = '__yt_mac_sb_ts__';
      ts.textContent = formatTimestamp(cue.start_sec);

      const texts = document.createElement('div');
      texts.className = '__yt_mac_sb_texts__';
      const primaryText = settings.sidebar_highlight_orig ? (origText || viText) : viText;
      const secondaryText = settings.sidebar_highlight_orig ? viText : origText;

      const primaryEl = document.createElement('div');
      primaryEl.className = '__yt_mac_sb_vi__';
      primaryEl.textContent = primaryText;
      texts.appendChild(primaryEl);

      if (settings.sidebar_bilingual && secondaryText && secondaryText !== primaryText) {
        const secondaryEl = document.createElement('div');
        secondaryEl.className = '__yt_mac_sb_orig__';
        secondaryEl.textContent = secondaryText;
        texts.appendChild(secondaryEl);
      }

      const jumpBtn = document.createElement('button');
      jumpBtn.className = '__yt_mac_sb_jump_btn__';
      jumpBtn.title = `Chuyển tới ${formatTimestamp(cue.start_sec)}`;
      jumpBtn.setAttribute('aria-label', `Chuyển tới ${formatTimestamp(cue.start_sec)}`);
      const playSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      playSvg.setAttribute('viewBox', '0 0 24 24');
      playSvg.setAttribute('width', '14');
      playSvg.setAttribute('height', '14');
      const playPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      playPath.setAttribute('fill', 'currentColor');
      playPath.setAttribute('d', 'M8 5v14l11-7z');
      playSvg.appendChild(playPath);
      jumpBtn.appendChild(playSvg);
      jumpBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        userManualScrollUntil = 0;
        seekActiveVideo(cue.start_sec);
      });

      row.append(ts, texts, jumpBtn);
      frag.appendChild(row);
    }
    list.appendChild(frag);
  }

  function scrollActiveSidebarCue(force) {
    if (!settings.sidebar_open) return;
    if (!force && Date.now() < userManualScrollUntil) return;
    const list = document.getElementById('__yt_mac_sb_list__');
    if (!list) return;
    const el = list.querySelector(`.__yt_mac_sb_item__[data-cue-index="${activeCueIndex}"]`);
    if (el) {
      // Scroll ONLY the sidebar's own container so the outer YouTube page scroll is NEVER affected
      const targetTop = Math.max(0, el.offsetTop - (list.clientHeight - el.clientHeight) / 2);
      list.scrollTo({ top: targetTop, behavior: force ? 'auto' : 'smooth' });
    }
  }

  function toggleVietsubPopup() {
    ensureStyles();
    ensureOverlays();
    const popup = ensurePopup();
    if (!popup) return;

    popupOpen = !popupOpen;
    popup.classList.toggle('open', popupOpen);

    if (popupOpen && !isAnyOverlayEnabled()) {
      settings.enabled = true;
      const chk = document.getElementById('__yt_mac_vs_chk_enabled__');
      if (chk) chk.checked = true;
      saveSettings();
      applyOverlayStyles();
      requestSubtitlesForCurrentVideo(false);
    }
  }
  window.__YT_MAC_TOGGLE_VIETSUB_POPUP__ = toggleVietsubPopup;

  function isLiveStream() {
    try {
      const player = document.getElementById('movie_player');
      if (player) {
        if (player.querySelector('.ytp-live')) return true;
        if (typeof player.getPlayerResponse === 'function') {
          const pr = player.getPlayerResponse();
          if (pr && pr.videoDetails && pr.videoDetails.isLive === true) return true;
          const lbd =
            pr &&
            pr.microformat &&
            pr.microformat.playerMicroformatRenderer &&
            pr.microformat.playerMicroformatRenderer.liveBroadcastDetails;
          if (lbd && lbd.isLiveNow === true) return true;
        }
      }
      const v = getActiveVideo();
      if (v && v.duration === Infinity) return true;
    } catch (_) {}
    return false;
  }

  // Tier 2 fallback: harvest original-language captions from #movie_player;
  // if #movie_player also has no CC, escalate to Tier 3 Offline Whisper Native STT (VOD only)!
  async function tryWebViewCaptionFallback(videoId) {
    if (triedWebViewFallbackFor === videoId) return;
    triedWebViewFallbackFor = videoId;
    const v = getActiveVideo();
    const curSec = v && isFinite(v.currentTime) ? v.currentTime : 0;
    try {
      const player = document.getElementById('movie_player');
      const pr = player && typeof player.getPlayerResponse === 'function'
        ? player.getPlayerResponse()
        : window.ytInitialPlayerResponse;
      const tracks =
        pr &&
        pr.captions &&
        pr.captions.playerCaptionsTracklistRenderer &&
        pr.captions.playerCaptionsTracklistRenderer.captionTracks;
      if (Array.isArray(tracks) && tracks.length) {
        const langBase = (t) => String((t && t.languageCode) || '').toLowerCase().split('-')[0];
        const hasManual = tracks.some((t) => t.kind !== 'asr');
        // Detect true original spoken language (default audioTrack -> confirmed single ASR -> title script)
        let origFamily = '';
        try {
          const fmts = pr && pr.streamingData && pr.streamingData.adaptiveFormats;
          if (Array.isArray(fmts)) {
            const defFmt = fmts.find((f) => f && f.audioTrack && f.audioTrack.audioIsDefault);
            if (defFmt && defFmt.audioTrack && defFmt.audioTrack.id) {
              origFamily = String(defFmt.audioTrack.id).split('.')[0].split('-')[0].toLowerCase();
            }
          }
          if (!origFamily) {
            const asrs = tracks.filter((t) => t.kind === 'asr');
            if (asrs.length === 1 && asrs[0].languageCode) {
              const asrBase = langBase(asrs[0]);
              const manualConfirms = tracks.some((t) => t.kind !== 'asr' && langBase(t) === asrBase);
              if (!hasManual || manualConfirms) {
                origFamily = asrBase;
              }
            }
          }
          if (!origFamily && pr && pr.videoDetails && pr.videoDetails.title) {
            const ttl = String(pr.videoDetails.title);
            if (/[\u3040-\u30FF]/.test(ttl)) origFamily = 'ja';
            else if (/[\uAC00-\uD7AF]/.test(ttl)) origFamily = 'ko';
            else if (/[\u4E00-\u9FFF]/.test(ttl)) origFamily = 'zh';
            else if (/[\u0E00-\u0E7F]/.test(ttl)) origFamily = 'th';
            else if (/[\u0400-\u04FF]/.test(ttl)) origFamily = 'ru';
          }
        } catch (_) {}

        let picked = null;
        if (currentSourceOverride && currentSourceOverride !== 'auto') {
          if (currentSourceOverride.startsWith('asr:')) {
            const want = currentSourceOverride.slice(4).toLowerCase();
            picked = tracks.find((t) => t.kind === 'asr' && String(t.languageCode || '').toLowerCase() === want);
          } else {
            const want = currentSourceOverride.toLowerCase();
            picked =
              tracks.find((t) => t.kind !== 'asr' && String(t.languageCode || '').toLowerCase() === want) ||
              tracks.find((t) => String(t.languageCode || '').toLowerCase() === want);
          }
        }
        if (!picked) {
          picked =
            (origFamily && tracks.find((t) => t.kind !== 'asr' && langBase(t) === origFamily)) ||
            tracks.find((t) => t.kind !== 'asr') ||
            (origFamily && tracks.find((t) => t.kind === 'asr' && langBase(t) === origFamily)) ||
            tracks[0];
        }
        if (picked && picked.baseUrl) {
          const url = picked.baseUrl.includes('fmt=')
            ? picked.baseUrl
            : `${picked.baseUrl}${picked.baseUrl.includes('?') ? '&' : '?'}fmt=json3`;
          const resp = await fetch(url, { credentials: 'include' });
          if (resp.ok) {
            const json3 = await resp.json();
            const events = Array.isArray(json3.events) ? json3.events : [];
            const rawCues = [];
            for (const ev of events) {
              if (ev.aAppend || typeof ev.tStartMs !== 'number' || !Array.isArray(ev.segs)) continue;
              const text = ev.segs
                .map((s) => s.utf8 || '')
                .join('')
                .replace(/\s+/g, ' ')
                .trim();
              if (!text) continue;
              const start = ev.tStartMs / 1000;
              const dur = (typeof ev.dDurationMs === 'number' ? ev.dDurationMs : 2000) / 1000;
              rawCues.push({ start_sec: start, end_sec: start + dur, text });
            }
            if (rawCues.length) {
              postIpc({
                type: 'subtitle_fetch',
                video_id: videoId,
                start_sec: curSec,
                target_lang: settings.target_lang || 'vi',
                fallback_cues: rawCues,
                fallback_lang: picked.languageCode || 'auto',
                allow_stt: false,
              });
              return;
            }
          }
        }
      }
    } catch (_) {}

    // Disable automatic Whisper AI on live streams to avoid wasting CPU/GPU/RAM
    if (isLiveStream()) {
      if (videoId === currentVideoId) {
        currentStatus = 'live_unsupported';
        currentMessage = 'Chưa hỗ trợ Whisper AI cho video phát trực tiếp (Live).';
        updateStatusUi();
        renderSidebarItems();
      }
      return;
    }

    // Neither Tier 1 nor Tier 2 found any CC -> trigger Tier 3 Offline Whisper Native STT!
    postIpc({
      type: 'subtitle_fetch',
      video_id: videoId,
      start_sec: curSec,
      target_lang: settings.target_lang || 'vi',
      fallback_cues: null,
      fallback_lang: null,
      allow_stt: true,
    });
  }

  function readPlayerCaptionTracks() {
    try {
      const player = document.getElementById('movie_player');
      const pr = player && typeof player.getPlayerResponse === 'function'
        ? player.getPlayerResponse()
        : window.ytInitialPlayerResponse;
      const tracks =
        pr &&
        pr.captions &&
        pr.captions.playerCaptionsTracklistRenderer &&
        pr.captions.playerCaptionsTracklistRenderer.captionTracks;
      if (!Array.isArray(tracks) || !tracks.length) return [];
      return tracks.map((t) => {
        const isAsr = t.kind === 'asr';
        const lang = String(t.languageCode || 'und');
        const rawName =
          (t.name && (t.name.simpleText || (Array.isArray(t.name.runs) && t.name.runs[0] && t.name.runs[0].text))) ||
          '';
        return {
          code: isAsr ? `asr:${lang}` : lang,
          label: rawName ? String(rawName).trim() : isAsr ? `${lang} (Auto)` : lang,
          is_asr: isAsr,
        };
      });
    } catch (_) {
      return [];
    }
  }

  function updateSourceLangDropdown() {
    const sel = document.getElementById('__yt_mac_vs_source_lang__');
    if (!sel) return;
    const tracks = currentAvailableTracks.length ? currentAvailableTracks : readPlayerCaptionTracks();
    sel.textContent = '';

    const autoOpt = document.createElement('option');
    autoOpt.value = 'auto';
    const detected =
      currentDetectedSourceLang &&
      currentDetectedSourceLang !== 'auto' &&
      currentDetectedSourceLang !== 'und'
        ? currentDetectedSourceLang
        : '';
    autoOpt.textContent = detected ? `Auto detect (${detected})` : 'Auto detect';
    sel.appendChild(autoOpt);

    const seen = new Set();
    for (const t of tracks) {
      if (!t || !t.code || seen.has(t.code)) continue;
      seen.add(t.code);
      const opt = document.createElement('option');
      opt.value = t.code;
      opt.textContent = t.label || t.code;
      sel.appendChild(opt);
    }

    if (currentSourceOverride !== 'auto' && !seen.has(currentSourceOverride)) {
      currentSourceOverride = 'auto';
    }
    sel.value = currentSourceOverride;
  }

  function currentCacheKey(vid) {
    return `${vid}:${currentSourceOverride || 'auto'}:${settings.target_lang || 'vi'}`;
  }

  function requestSubtitlesForCurrentVideo(force) {
    const vid = getWatchVideoId();
    if (!vid) {
      currentVideoId = null;
      currentSourceOverride = 'auto';
      currentAvailableTracks = [];
      currentDetectedSourceLang = '';
      currentCues = [];
      activeCueIndex = -1;
      currentStatus = 'idle';
      currentMessage = '';
      updateSourceLangDropdown();
      syncSidebarVisibility();
      return;
    }

    if (vid !== currentVideoId) {
      currentSourceOverride = 'auto';
      currentAvailableTracks = readPlayerCaptionTracks();
      currentDetectedSourceLang = '';
      updateSourceLangDropdown();
    }

    if (!isAnyOverlayEnabled() && !settings.sidebar_open) return;

    // Instant 0ms restore from per-(videoId, sourceOverride, targetLang) in-memory cache ONLY when "ready"
    const cKey = currentCacheKey(vid);
    if (!force && cuesCacheByVideoId.has(cKey)) {
      const hit = cuesCacheByVideoId.get(cKey);
      if (hit && hit.status === 'ready' && hit.cues && hit.cues.length) {
        currentVideoId = vid;
        currentStatus = hit.status;
        currentMessage = hit.message;
        currentCues = hit.cues;
        if (Array.isArray(hit.available_tracks) && hit.available_tracks.length) {
          currentAvailableTracks = hit.available_tracks;
        }
        currentDetectedSourceLang = hit.source_lang || '';
        updateSourceLangDropdown();
        updateStatusUi();
        renderSidebarItems();
        syncActiveSubtitle();
        return;
      }
    }

    if (
      !force &&
      vid === currentVideoId &&
      (currentStatus === 'ready' ||
        currentStatus === 'loading' ||
        currentStatus === 'translating' ||
        currentStatus === 'stt_rolling' ||
        currentStatus === 'live_unsupported')
    ) {
      return;
    }

    currentVideoId = vid;
    currentCues = [];
    activeCueIndex = -1;
    currentStatus = 'loading';
    currentMessage = 'Đang tải phụ đề YouTube...';
    triedWebViewFallbackFor = null;
    sttInFlight = false;
    sttCoveredRanges = [];
    updateStatusUi();
    renderSidebarItems();

    const v = getActiveVideo();
    postIpc({
      type: 'subtitle_fetch',
      video_id: vid,
      start_sec: v && isFinite(v.currentTime) ? v.currentTime : 0,
      target_lang: settings.target_lang || 'vi',
      source_lang_override: currentSourceOverride === 'auto' ? null : currentSourceOverride,
      fallback_cues: null,
      fallback_lang: null,
    });
  }

  window.__YT_MAC_SYNC_SUBTITLE_SETTINGS__ = function (partial) {
    if (!partial || typeof partial !== 'object') return;
    Object.assign(settings, partial);
    if (window.__YT_MAC_CONFIG__) {
      window.__YT_MAC_CONFIG__.subtitle = Object.assign({}, settings);
      try {
        window.localStorage.setItem(
          '__yt_mac_cfg_override__',
          JSON.stringify({
            bootId: window.__YT_MAC_BOOT_ID__,
            config: window.__YT_MAC_CONFIG__,
          })
        );
      } catch (_) {}
    }
    const enChk = document.getElementById('__yt_mac_vs_chk_enabled__');
    if (enChk) enChk.checked = Boolean(settings.enabled);
    const biChk = document.getElementById('__yt_mac_vs_chk_bilingual__');
    if (biChk) biChk.checked = Boolean(settings.bilingual);
    const langSel = document.getElementById('__yt_mac_vs_target_lang__');
    if (langSel) langSel.value = settings.target_lang || 'vi';
    const sbBtn = document.getElementById('__yt_mac_vs_sidebar_btn__');
    if (sbBtn) {
      sbBtn.textContent = settings.sidebar_open ? 'Đóng Sidebar' : 'Mở Sidebar';
      sbBtn.classList.toggle('active', Boolean(settings.sidebar_open));
    }
    applyOverlayStyles();
    syncSidebarVisibility();
    if (isAnyOverlayEnabled() || settings.sidebar_open) {
      requestSubtitlesForCurrentVideo(false);
    }
    syncActiveSubtitle();
  };

  window.__YT_MAC_CLEAR_SUBTITLE_CACHE__ = function () {
    cuesCacheByVideoId.clear();
    currentCues = [];
    activeCueIndex = -1;
    currentStatus = 'idle';
    currentMessage = 'Đã xóa cache phụ đề.';
    updateStatusUi();
    renderSidebarItems();
    showSidebarToast('Đã xóa toàn bộ cache phụ đề.');
    if (isAnyOverlayEnabled() || settings.sidebar_open) {
      requestSubtitlesForCurrentVideo(true);
    }
  };

  window.__YT_MAC_SUBTITLE_UPDATE__ = function (payload) {
    if (!payload) return;
    if (
      payload.status === 'ready' &&
      Array.isArray(payload.cues) &&
      payload.cues.length &&
      payload.video_id
    ) {
      if (cuesCacheByVideoId.size >= 24) {
        const firstKey = cuesCacheByVideoId.keys().next().value;
        if (firstKey) cuesCacheByVideoId.delete(firstKey);
      }
      cuesCacheByVideoId.set(
        `${payload.video_id}:${currentSourceOverride || 'auto'}:${payload.target_lang || settings.target_lang || 'vi'}`,
        {
          status: payload.status,
          message: payload.message || '',
          cues: payload.cues,
          source_lang: payload.source_lang || '',
          available_tracks: Array.isArray(payload.available_tracks) ? payload.available_tracks : [],
        }
      );
    }
    if (payload.video_id !== currentVideoId) return;
    if (payload.target_lang && payload.target_lang !== (settings.target_lang || 'vi')) return;
    if (Array.isArray(payload.available_tracks) && payload.available_tracks.length) {
      currentAvailableTracks = payload.available_tracks;
    }
    if (payload.source_lang) {
      currentDetectedSourceLang = payload.source_lang;
    }
    updateSourceLangDropdown();
    currentStatus = payload.status || 'idle';
    currentMessage = payload.message || '';
    if (Array.isArray(payload.cues)) {
      currentCues = payload.cues;
    }
    if (currentStatus === 'stt_rolling' || currentStatus === 'error' || currentStatus === 'ready') {
      sttInFlight = false;
    }
    updateStatusUi();
    renderSidebarItems();
    syncActiveSubtitle();

    if (currentStatus === 'no_captions') {
      tryWebViewCaptionFallback(payload.video_id);
    } else if (currentStatus === 'stt_rolling') {
      pumpMseSttWindow();
    }
  };

  function recordSttRange(startSec, endSec) {
    if (!(endSec > startSec)) return;
    sttCoveredRanges.push([startSec, endSec]);
    sttCoveredRanges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const r of sttCoveredRanges) {
      if (!merged.length || r[0] > merged[merged.length - 1][1] + 0.5) {
        merged.push([r[0], r[1]]);
      } else {
        merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], r[1]);
      }
    }
    sttCoveredRanges = merged;
  }

  function nextUncoveredSttStart(curSec) {
    let target = Math.max(0, curSec - 0.5);
    for (const [a, b] of sttCoveredRanges) {
      if (target >= a - 0.5 && target < b) {
        target = b;
      }
    }
    return target;
  }

  let sharedDecodeCtx = null;
  let lastSttTailPcm = null; // { videoId, endSec, pcm16: Int16Array }

  function uint8ToBase64(u8) {
    let bin = '';
    const step = 0x8000;
    for (let i = 0; i < u8.length; i += step) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + step));
    }
    return btoa(bin);
  }

  async function decodeAudioBytesTo16kPcm(bytes) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedDecodeCtx) {
      sharedDecodeCtx = new AudioCtx();
    }
    const copy = bytes.slice().buffer;
    const audioBuf = await sharedDecodeCtx.decodeAudioData(copy);
    const numCh = audioBuf.numberOfChannels || 1;
    const srcLen = audioBuf.length;
    const srcRate = audioBuf.sampleRate || 48000;
    const durationSec = audioBuf.duration || srcLen / srcRate;

    const mono = new Float32Array(srcLen);
    for (let ch = 0; ch < numCh; ch++) {
      const chData = audioBuf.getChannelData(ch);
      for (let i = 0; i < srcLen; i++) {
        mono[i] += chData[i] / numCh;
      }
    }

    const ratio = srcRate / 16000;
    const outLen = Math.floor(srcLen / ratio);
    const pcm16 = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = mono[idx] || 0;
      const s1 = idx + 1 < srcLen ? mono[idx + 1] : s0;
      const sample = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
      pcm16[i] = sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767);
    }
    return { pcm16, durationSec };
  }

  async function pumpMseSttWindow() {
    if (currentStatus !== 'stt_rolling' || sttInFlight) return;
    if (isLiveStream()) return;
    if (!currentVideoId || (!isAnyOverlayEnabled() && !settings.sidebar_open)) return;
    if (typeof window.__YT_MAC_GET_MSE_AUDIO_BYTES__ !== 'function') return;

    const v = getActiveVideo();
    if (!v) return;
    const curSec = isFinite(v.currentTime) ? v.currentTime : 0;
    const uncoveredStart = nextUncoveredSttStart(curSec);

    // Transcribe up to 120s ahead of playback so subtitles are ALWAYS ready before the speaker talks!
    if (uncoveredStart > curSec + 120.0) return;

    // Fast 10s bootstrap window when viewer is waiting right at curSec; 20s rolling windows ahead
    const isUrgent = uncoveredStart <= curSec + 8.0;
    const targetDur = isUrgent ? 10 : 20;

    const win = window.__YT_MAC_GET_MSE_AUDIO_BYTES__(currentVideoId, uncoveredStart, targetDur);
    if (!win || !win.bytes || win.bytes.byteLength < 512) return;

    sttInFlight = true;
    const vid = currentVideoId;
    try {
      const decoded = await decodeAudioBytesTo16kPcm(win.bytes);
      if (!decoded || !decoded.pcm16 || decoded.durationSec < 1.0 || vid !== currentVideoId) {
        sttInFlight = false;
        return;
      }
      const exactEnd = win.windowStartSec + decoded.durationSec;
      // Avoid spinning if the only available chunk doesn't advance past uncoveredStart yet
      if (exactEnd <= uncoveredStart + 0.5) {
        sttInFlight = false;
        return;
      }

      // Prepend 1.5s PCM tail from the previous contiguous window so words crossing Cluster edges
      // are never cut in half, without re-decoding or re-transcribing a full 10s Cluster!
      let sendStartSec = win.windowStartSec;
      let sendPcm = decoded.pcm16;
      if (
        lastSttTailPcm &&
        lastSttTailPcm.videoId === vid &&
        Math.abs(lastSttTailPcm.endSec - win.windowStartSec) < 0.35
      ) {
        const tail = lastSttTailPcm.pcm16;
        const combined = new Int16Array(tail.length + decoded.pcm16.length);
        combined.set(tail, 0);
        combined.set(decoded.pcm16, tail.length);
        sendPcm = combined;
        sendStartSec = Math.max(0, win.windowStartSec - tail.length / 16000.0);
      }

      const tailSamples = Math.min(decoded.pcm16.length, 24000); // 1.5s @ 16kHz
      lastSttTailPcm = {
        videoId: vid,
        endSec: exactEnd,
        pcm16: decoded.pcm16.slice(decoded.pcm16.length - tailSamples),
      };

      recordSttRange(win.windowStartSec, exactEnd);
      postIpc({
        type: 'subtitle_stt_window',
        video_id: vid,
        window_start_sec: sendStartSec,
        target_lang: settings.target_lang || 'vi',
        pcm_i16_b64: uint8ToBase64(new Uint8Array(sendPcm.buffer)),
      });
    } catch (_) {
      sttInFlight = false;
    }
  }

  function mountVietsubButton() {
    const rightControls = document.querySelector('#movie_player .ytp-right-controls');
    if (!rightControls) return;

    ensureStyles();
    ensureOverlays();

    let btn = document.getElementById('__yt_mac_vietsub_btn__');
    if (!btn) {
      btn = document.createElement('button');
      btn.id = '__yt_mac_vietsub_btn__';
      btn.className = 'ytp-button';
      btn.title = 'Phụ đề dịch';
      btn.setAttribute('aria-label', 'Phụ đề dịch');

      const pill = document.createElement('span');
      pill.className = '__yt_mac_vs_pill__';
      pill.appendChild(createGeminiSvgIcon());
      btn.appendChild(pill);

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleVietsubPopup();
      });

      const insertBeforeEl =
        document.getElementById('__yt_mac_loop_btn__') ||
        rightControls.querySelector('.ytp-miniplayer-button') ||
        rightControls.querySelector('.ytp-size-button') ||
        rightControls.querySelector('.ytp-fullscreen-button') ||
        null;
      const targetParent = (insertBeforeEl && insertBeforeEl.parentNode) || rightControls;
      targetParent.insertBefore(btn, insertBeforeEl);
    }
    btn.classList.toggle('vs-active', isAnyOverlayEnabled());
  }

  function syncActiveSubtitle() {
    const vid = getWatchVideoId();
    if (vid !== currentVideoId) {
      if (vid && (isAnyOverlayEnabled() || settings.sidebar_open)) {
        requestSubtitlesForCurrentVideo(false);
      } else if (!vid) {
        currentVideoId = null;
        currentCues = [];
        activeCueIndex = -1;
        const vOv = document.getElementById('__yt_mac_vietsub_overlay__');
        const oOv = document.getElementById('__yt_mac_origsub_overlay__');
        if (vOv) vOv.classList.remove('visible');
        if (oOv) oOv.classList.remove('visible');
      }
      syncSidebarVisibility();
    }

    const wantOverlays = isAnyOverlayEnabled();
    const wantSidebar = Boolean(settings.sidebar_open && vid);

    if (!wantOverlays) {
      const vOv = document.getElementById('__yt_mac_vietsub_overlay__');
      const oOv = document.getElementById('__yt_mac_origsub_overlay__');
      if (vOv) vOv.classList.remove('visible');
      if (oOv) oOv.classList.remove('visible');
    }

    if ((!wantOverlays && !wantSidebar) || !currentCues.length) {
      return;
    }

    const v = getActiveVideo();
    if (!v) return;
    const t = v.currentTime;

    let found = -1;
    for (let i = 0; i < currentCues.length; i++) {
      if (t >= currentCues[i].start_sec && t <= currentCues[i].end_sec) {
        found = i;
        break;
      }
    }

    if (found !== -1 && currentStatus === 'translating' && !currentCues[found].translated) {
      const now = Date.now();
      if (now - lastCursorSentMs > 900) {
        lastCursorSentMs = now;
        postIpc({ type: 'subtitle_cursor', sec: t });
      }
    }

    if (wantOverlays) {
      const { viOv, origOv } = ensureOverlays();
      const viBox = document.getElementById('__yt_mac_vietsub_box__');
      const origBox = document.getElementById('__yt_mac_origsub_box__');

      if (found !== -1) {
        const cue = currentCues[found];
        const origText = cleanSubtitleText(cue.original);
        const viText = cleanSubtitleText(cue.translated) || origText;

        if (settings.enabled && viOv && viBox && viText) {
          viBox.textContent = viText;
          viOv.classList.add('visible');
          applyClampedPosition(viOv, settings.vi_x_pct, settings.vi_y_pct);
        } else if (viOv) {
          viOv.classList.remove('visible');
        }

        if (settings.bilingual && origOv && origBox && origText) {
          origBox.textContent = origText;
          origOv.classList.add('visible');
          applyClampedPosition(origOv, settings.orig_x_pct, settings.orig_y_pct);
        } else if (origOv) {
          origOv.classList.remove('visible');
        }
      } else {
        if (viOv) viOv.classList.remove('visible');
        if (origOv) origOv.classList.remove('visible');
      }
    }

    if (found !== activeCueIndex) {
      const list = document.getElementById('__yt_mac_sb_list__');
      if (list && activeCueIndex !== -1) {
        const prev = list.querySelector(`.__yt_mac_sb_item__[data-cue-index="${activeCueIndex}"]`);
        if (prev) prev.classList.remove('active');
      }
      activeCueIndex = found;
      if (list && activeCueIndex !== -1) {
        const cur = list.querySelector(`.__yt_mac_sb_item__[data-cue-index="${activeCueIndex}"]`);
        if (cur) cur.classList.add('active');
        scrollActiveSidebarCue(false);
      }
    }
  }

  function init() {
    ensureStyles();
    document.addEventListener('click', () => {
      if (popupOpen) {
        popupOpen = false;
        const p = document.getElementById('__yt_mac_vietsub_popup__');
        if (p) p.classList.remove('open');
      }
      const em = document.getElementById('__yt_mac_sb_export_menu__');
      if (em) em.classList.remove('open');
    });
    window.addEventListener('resize', () => {
      applyOverlayStyles();
    });
    window.addEventListener('yt-navigate-finish', () => {
      setTimeout(() => {
        mountVietsubButton();
        syncSidebarVisibility();
        if (settings.enabled || settings.sidebar_open) {
          requestSubtitlesForCurrentVideo(false);
        }
      }, 150);
    });
    setInterval(() => {
      mountVietsubButton();
      syncActiveSubtitle();
      if (currentStatus === 'stt_rolling') {
        pumpMseSttWindow();
      }
    }, 150);
    mountVietsubButton();
    syncSidebarVisibility();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
