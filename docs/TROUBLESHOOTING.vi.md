# TubeNoad — Tài liệu các vấn đề kỹ thuật & Cách xử lý

[English](TROUBLESHOOTING.md) | **Tiếng Việt**

Tài liệu này ghi lại toàn bộ các lỗi thực tế đã phát sinh trong quá trình xây dựng và kiểm thử **TubeNoad** trên macOS (`WKWebView` + Rust) và Windows (`WebView2` + Rust), nguyên nhân gốc và cách giải quyết đã được kiểm chứng bằng số liệu đo trực tiếp.

---

## Vấn đề 1: Quảng cáo video & màn hình tĩnh "Sponsored" (end-card) vẫn lọt qua khi chuyển video

### Triệu chứng
* Khi mở video từ trang tìm kiếm/đề xuất (SPA navigation), trình phát vẫn hiển thị màn hình quảng cáo tĩnh (*"Sponsored / Visit site"*) kèm nút **Skip >|** dù đã lọc `ytInitialPlayerResponse`.

### Nguyên nhân gốc
1. Khi điều hướng nội bộ (SPA), YouTube tải dữ liệu video qua `fetch` (`Response.prototype.text()` / `.json()`) hoặc `XMLHttpRequest` (`responseType = 'json'`, bỏ qua `JSON.parse`) và bọc `adPlacements` / `playerAds` sâu bên trong object con (`playerResponse`, `response`, `contents`, `onResponseReceivedEndpoints`).
2. Màn hình quảng cáo tĩnh/end-card không phải lúc nào cũng mang class `.ad-showing` mà có thể dùng `.ad-interrupting` hoặc `.ytp-ad-player-overlay`.
3. Nút **Skip** đôi khi bỏ qua lệnh `.click()` đơn thuần nếu không có chuỗi sự kiện chuột đầy đủ.

### Cách xử lý (`assets/scripts/adblock_inject.js`)
* Viết hàm đệ quy `pruneAdsDeep(node)` quét sâu trên cả `ytInitialPlayerResponse`, `JSON.parse`, `Response.prototype.json`, `Response.prototype.text` và `XMLHttpRequest.prototype.response`.
* Mở rộng nhận diện trạng thái quảng cáo (`ad-showing`, `ad-interrupting`, `.ytp-ad-player-overlay`, `.ytp-skip-ad-button`, `.ytp-ad-visit-advertiser-button`).
* Mô phỏng chuỗi sự kiện thật (`pointerdown` → `mousedown` → `pointerup` → `mouseup` → `click`) và tự động lưu/khôi phục trạng thái `video.muted` + `playbackRate` sau khi quảng cáo kết thúc.

---

## Vấn đề 2: Thông báo "Experiencing interruptions?" và bị phạt delay 3–5 giây mỗi lần mở video

### Triệu chứng
* Mỗi khi mở một video mới, trình phát bị treo 3–5 giây, đôi khi reset `currentTime` về `0.00` ở trạng thái `ad-created paused-mode`, và hiện thông báo *"Experiencing interruptions? Find out why"* (tiếng Việt: *"Bạn đang gặp sự cố gây gián đoạn?"*).

### Nguyên nhân gốc (kiểm chứng bằng `--test-url` & `--test-spa`)
1. **Gán mảng rỗng `[]` thay vì xóa khóa (`delete`):** Khi gán `adPlacements = []`, `playerAds = []`, `adSlots = []`, trình phát YouTube vẫn khởi tạo trạng thái `ad-created` rồi treo chờ quảng cáo ảo.
2. **Chặn cứng tầng mạng (`WKContentRuleList`) & ẩn `#player-ads`:** Chặn cứng `doubleclick.net`, `googlesyndication.com`, `/youtubei/v1/log_event`, `/api/stats/atr` kích hoạt bẫy `onerror`; ẩn `#player-ads` bằng `display: none` kích hoạt kiểm tra CSS Anti-Adblock.
3. **Phát hiện monkey-patch qua `Function.prototype.toString`:** Ghi đè `JSON.parse`, `Response.prototype.*` mà không trả `[native code]` dễ bị phát hiện.
4. **Thẻ DOM mới của thông báo:** YouTube bọc thông báo trong `<yt-ephemeral-actions class="ytEphemeralActionsHost">` chứa `<snackbar-view-model>` (`.snackbarViewModelEngagementBarWrapper`), không có thẻ `<a>` bên trong.

### Cách xử lý đã kiểm chứng
1. **Dùng `delete node[key]`** cho `adPlacements`, `playerAds`, `adSlots`, `adBreakHeartbeatParams`, `adBreakParams`, `adParams` (giống `json-prune` của uBlock Origin).
2. **Ngụy trang `[native code]`** bằng `WeakMap` + `Function.prototype.toString` (`maskAsNative`) cho mọi hàm native bị hook.
3. **Chỉ giữ luật CSS trong `assets/content_rules.json`** (không chặn cứng mạng và **không** ẩn `#player-ads`).
4. **Ẩn trực tiếp bằng CSS & JS** các thẻ `<yt-ephemeral-actions>`, `.ytEphemeralActionsHost`, `<snackbar-view-model>` và `.snackbarViewModelEngagementBarWrapper` (khớp cả `"experiencing interruptions"` lẫn `"gián đoạn"`).

### Kết quả đo thực tế (video `Ct6BUPvE2sM`)
* **Trước khi sửa:** `[+2344ms]` phát tạm → `[+7730ms]` hiện `SNACKBAR-VIEW-MODEL` → `[+12502ms]` bị dừng về `t=0.00` (`ad-created`, `paused-mode`).
* **Sau khi sửa:** `[+1956ms]` bắt đầu phát mượt → `[+12502ms]` đang phát ở `t=11.25s`, `ad=false`, `interrupt=false`, không có `ad-created`.

---

## Vấn đề 3: SponsorBlock tua nhầm khi quảng cáo đang chạy

### Cách xử lý (`assets/scripts/sponsorblock.js`)
* Xuất hàm `window.__YT_MAC_IS_AD_ACTIVE__()` từ `adblock_inject.js` và chặn `checkAndSkip()` chạy khi đang có quảng cáo.

---

## Vấn đề 4: Thẻ "Sponsored" ngoài trang chủ để lại ô trống trên lưới video

### Cách xử lý
* Tiêm CSS dùng bộ chọn `:has()` trong `adblock_inject.js`:
  ```css
  ytd-rich-item-renderer:has(ytd-ad-slot-renderer),
  ytd-rich-item-renderer:has(ad-slot-renderer) {
    display: none !important;
  }
  ```

---

## Vấn đề 5: Quy trình kiểm thử khách quan (`--test-url` & `--test-spa`)

### Cách xử lý (`src/main.rs`)
* Tích hợp cờ CLI `--test-url <URL>` và `--test-spa` cùng kênh IPC `debug_log` để đo chính xác thời điểm phát, kiểm tra quảng cáo và thẻ DOM thông báo rồi tự thoát.

---

## Vấn đề 6: Xử lý logo macOS & Windows

### Cách xử lý
1. Dùng thuật toán BFS flood-fill từ 4 cạnh ảnh (Swift/CoreGraphics) để chỉ làm trong suốt nền trắng ngoài khiên, xuất `assets/icon.png` (1024×1024).
2. Tạo `assets/icon.icns` (`sips` + `iconutil`) cho `TubeNoad.app` và `assets/icon.ico` đa kích thước (`16`–`256px`) nhúng qua `build.rs` (`winresource`) cho `TubeNoad.exe`.
3. Gắn icon runtime trên Dock macOS qua `NSApplication::sharedApplication(mtm).setApplicationIconImage(...)`.

---

## Vấn đề 7: Google Login & Copy/Paste trong `WKWebView`

### Cách xử lý
* Đặt `User-Agent` chuẩn theo hệ điều hành (Safari trên macOS, Chrome trên Windows) để Google OAuth hoạt động bình thường.
* Khai báo `Edit` submenu chuẩn với `PredefinedMenuItem` (`cut`, `copy`, `paste`, `select_all`, `undo`, `redo`) trong `muda` trên macOS.

---

## Vấn đề 8: Vượt phạt đệm chậm 5–10s phía server & giới hạn 40s PO Token của client `IOS`

### Phát hiện thực tế
1. **Phạt đệm phía server trên `WEB`:** Ngay cả khi đã vô hiệu hóa `onAbnormalityDetected` và lọc `/get_watch`, máy chủ YouTube vẫn có thể giữ `readyState = 0` trong 4–10 giây trên phiên bị gắn cờ.
2. **`IOS` InnerTube trả luồng sạch trong ~450ms** (trong khi `ANDROID_VR`, `TVHTML5`, `WEB_EMBED` trả `LOGIN_REQUIRED`/`403`), **nhưng** không có PO Token thì `googlevideo.com` trả `HTTP 403 Forbidden` từ phân đoạn số 8 (~giây 35–40).
3. **`fetch()` tới `http://127.0.0.1` hoặc custom scheme (`tubenoad://`)** từ trang `https://www.youtube.com` bị `WKWebView` chặn (`Load failed` do ATS/Mixed Content/CORS).
4. **Lỗi lệch 2 byte `sidx`:** `reference_count` nằm ở byte `30` (v0) / `38` (v1), còn byte `28–29` / `36–37` là `reserved` (`0`).

### Cách xử lý đã kiểm chứng (`src/innertube.rs` + `assets/scripts/hybrid_player.js`)
* **Truyền phân đoạn qua Rust IPC:** Rust tải phân đoạn fMP4 (`avc1` + `mp4a.40.2`) với retry 3 lần và gửi base64 qua IPC vào trình phát **MSE + `sidx`** 1 thẻ `<video>` duy nhất — không dính CORS/ATS, không cần mở cổng mạng.
* **Instant-Start Handoff:** Fast Player phát ngay từ `0:00` (~1.5–2.5s) trong khi `#movie_player` gốc đệm ngầm (tắt tiếng) phía sau. Khi player gốc đạt `readyState = 4` + đệm sẵn ≥ 2.5s (~giây 8–12, trước xa mốc 40s bị `403`), tự động chuyển giao mượt sang player gốc để xem không giới hạn thời lượng.

---

## Vấn đề 9: Tinh chỉnh chuyển giao mượt (Âm thanh, Chớp đen, Fullscreen/Chiếu rạp/CC, Trusted Types, Memory Leak)

* **Gãy/khựng âm thanh lúc chuyển:** Chờ `readyState >= 4` + đệm sẵn ≥ 2.5s, làm nóng CoreAudio ở `volume = 0`, khóa pha 2 luồng trong phạm vi `≤ 45ms` bằng tinh chỉnh `playbackRate` (`±0.12`), sau đó chạy **crossfade âm thanh 180ms theo đường cong Equal-Power (`cos`/`sin`)**.
* **Chớp màn hình đen:** Do CSS ẩn luôn `.html5-video-container` trong lúc Fast Player mờ dần. Sửa bằng ngoại trừ `:not(.html5-video-container)` để khung hình video gốc đã khóa pha luôn hiện sẵn bên dưới.
* **Trusted Types CSP (`require-trusted-types-for 'script'`):** Gán `innerHTML = '<svg>...'` bị chặn trên `youtube.com`. Sửa bằng cách tạo toàn bộ SVG icon qua `document.createElementNS`.
* **Đồng bộ Fullscreen / Chiếu rạp / Phụ đề CC:** Kích hoạt trực tiếp nút `.ytp-fullscreen-button`, `.ytp-size-button` và `.ytp-subtitles-button` gốc của YouTube để trạng thái `ytd-watch-flexy` luôn đồng bộ 100% trước và sau chuyển giao.
* **Chống Memory Leak:** Xóa `window.__YT_MAC_HYBRID_SEEK__ = null`, gọi tường minh `abort()` / `removeSourceBuffer()` / `endOfStream()` cho MSE `SourceBuffer`, hủy `activeLockTimer` & `activeCrossfadeRaf` khi đóng/đổi video, và giới hạn cache Rust tối đa 64 video có dọn TTL.

---

## Vấn đề 10: Không vào được trang đăng nhập Google & lỗi trắng trang khi mở app

### Nguyên nhân
1. Script tiêm vào chạy cả trên `accounts.google.com`, ảnh hưởng tới cơ chế BotGuard/Trusted Types của Google OAuth.
2. Trên macOS (`wry` 0.47 + `WKWebView`), `with_new_window_req_handler` được gọi cho **mọi điều hướng không phải main frame** (kể cả `<iframe>` ẩn). Kiểm tra `url.contains("youtube.com")` đã cướp iframe ẩn `accounts.youtube.com/accounts/CheckConnection` và nạp trang trắng đó vào cửa sổ chính.

### Cách xử lý
* Giới hạn toàn bộ script tiêm chỉ chạy trên `youtube.com` / `youtubekids.com` để `accounts.google.com` nguyên bản 100%.
* Trả về `true` trong `with_new_window_req_handler` cho `accounts.youtube.com`, `accounts.google.com` và `about:` để các iframe xác thực tải bình thường bên trong iframe.

---

## Vấn đề 11: Mở YouTube Music / Kids trong app & nút Back/Forward trên UI

### Cách xử lý
* Chặn `window.open` (chỉ khi ở cửa sổ chính, mở tab mới sang subdomain YouTube khác) và sự kiện click thẻ `<a>` để mở **YouTube Music**, **YouTube Kids**, **YouTube Studio** trực tiếp trong app.
* Gắn nút **Back (`←`) / Forward (`→`)** chỉ sáng khi có lịch sử đi tới/lùi: đặt logo vào giữa 2 nút trên `www.youtube.com`, gắn nội tuyến trên thanh header `ytmusic-nav-bar .left-content` ở YouTube Music (không che trình phát phía dưới), và đặt giữa phía trên ở YouTube Kids.

---

## Vấn đề 12: Video bị reload khi mở rộng từ Trình phát thu nhỏ (Miniplayer)

### Nguyên nhân
Rời khỏi `/watch` làm xóa `handedOffVideoId`, nên khi bấm mở rộng Miniplayer (`ytd-miniplayer[active]`), Fast Player tưởng là video mới và tải lại.

### Cách xử lý (`assets/scripts/hybrid_player.js`)
* Giữ `handedOffVideoId` khi `ytd-miniplayer[active]` đang bật.
* Trước khi khởi chạy Fast Player, kiểm tra nếu `#movie_player` gốc đã tải đúng `video_id` và đang phát sẵn (`readyState >= 2 && currentTime > 0.3 && !isNativeAd`) thì bỏ qua Fast Player.

---

## Vấn đề 13: Không xem được Livestream & không hiển thị khung Live Chat

### Nguyên nhân
1. Hook `window.open` bỏ qua tham số `target` (`"chatframe"`) nên điều hướng cả cửa sổ chính sang `/live_chat`.
2. Trên macOS, trả về `false` trong `with_new_window_req_handler` khiến `wry` huỷ luôn điều hướng của `<iframe id="chatframe">`, làm khung chat đứng mãi ở `about:blank`.

### Cách xử lý (`src/main.rs` + `assets/scripts/adblock_inject.js` + `assets/scripts/hybrid_player.js` + `src/innertube.rs`)
* Chỉ chặn `window.open` khi `window === window.top`, `!target || target === '_blank'` và khác hostname (không bao giờ đụng `/live_chat` hay iframe có tên).
* Trả về `true` trong `with_new_window_req_handler` cho `https://www.youtube.com/live_chat*`, `https://www.youtube.com/embed/`, `about:*`, `accounts.youtube.com` và `accounts.google.com` để iframe tải tự nhiên.
* Bỏ qua Fast Player trong `hybrid_player.js` và `innertube.rs` khi video đang phát trực tiếp (`isLive` / `is_live`).

---

## Vấn đề 14: Thiếu icon trên Windows (Titlebar/Taskbar) & thư mục WebView2

### Nguyên nhân
`winresource` trong `build.rs` chỉ nhúng `.ico` cho File Explorer. Trên Windows, `tao` không tự lấy icon `.exe` cho thanh tiêu đề (Titlebar) và thanh tác vụ (Taskbar) nếu không truyền `with_window_icon` và `with_taskbar_icon`. Ngoài ra, nếu không chỉ định `WebContext`, WebView2 tạo thư mục `.WebView2` ngay cạnh file `.exe` (gây lỗi quyền ghi trong `Program Files`).

### Cách xử lý (`src/main.rs`, `build.rs`, `Cargo.toml`, `src/tracker.rs`)
* Dùng `res.compile().expect(...)` kèm `cargo:rerun-if-changed=assets/icon.ico` trong `build.rs` để đảm bảo CI luôn nhúng icon `.exe` thành công.
* Nhúng ảnh 256×256 `assets/icon_256.png`, giải mã RGBA qua crate `png` trên Windows và gán cho cả `WindowBuilder::with_window_icon` lẫn `WindowBuilderExtWindows::with_taskbar_icon`.
* Đặt `wry::WebContext::new(Some(%APPDATA%\tubenoad\webview2))` trên Windows để giữ phiên đăng nhập khi cập nhật `.exe` và chạy tốt ở mọi thư mục.
* Mở link ngoài và file log trên Windows với cờ `CREATE_NO_WINDOW` (`0x0800_0000`) và `rundll32 url.dll,FileProtocolHandler` (không nháy cửa sổ đen `cmd` và không cắt URL chứa ký tự `&`).

---

## Vấn đề 15: Lỗi "Nếu phát lại không bắt đầu ngay, hãy thử khởi động lại thiết bị của bạn." (Kẹt MSE)

### Nguyên nhân
Khi mở video có mốc thời gian giữa chừng (`&t=29s`, `&t=349s`) hoặc Fast Player fallback do lỗi `403`, việc gán trực tiếp `nativeVideo.currentTime = resumeAt` lúc `nativeVideo.readyState < 2` làm kẹt bộ nạp phân đoạn MSE của `#movie_player` ở `readyState = 1` / `buffering-mode` (`pState = 3`) quá 8 giây.

### Cách xử lý (`assets/scripts/hybrid_player.js`)
* Dùng API `nativePlayer.seekTo(sec, true)` và `nativePlayer.playVideo()` khi fallback/chuyển giao; nếu `nativeVideo.readyState < 2` thì chờ sự kiện `loadeddata` rồi mới seek.
* Bỏ qua Fast Player khi URL có `&t >= 20s` để player gốc của YouTube phát thẳng tại mốc thời gian yêu cầu.

---

## Vấn đề 16: Quyền Micrô trên macOS & Xóa cache trình duyệt

* **Quyền Micrô (`scripts/package_app.sh`):** Bổ sung `NSMicrophoneUsageDescription` và `NSSpeechRecognitionUsageDescription` vào `Info.plist` để macOS hiện hộp thoại xin quyền và hiển thị TubeNoad trong **System Settings → Privacy & Security → Microphone**.
* **Xóa cache trình duyệt (`src/menu.rs`, `src/main.rs`):** Thêm mục **Xóa cache trình duyệt (Clear Cache & Cookies)** trong menu **AdBlock** gọi `webview.clear_all_browsing_data()`, xóa cache InnerTube/SponsorBlock phía Rust và tải lại trang.

---

## Vấn đề 17: Phụ đề Vietsub, lỗi `HTTP 429` Google Translate & UX Sidebar

### Phát hiện & Cách xử lý (`src/subtitle.rs`, `assets/scripts/vietsub.js`, `src/menu.rs`)
1. **Lỗi `HTTP 429` từ Google Translate GTX:** Gửi nhiều lô liên tiếp tới `translate.googleapis.com` dễ bị giới hạn IP `429` (ảnh hưởng luôn `&tlang=vi`). Đã xử lý bằng **chuỗi dịch 4 tầng miễn phí tự động fallback**: YouTube `vi` / `&tlang=vi` → **Microsoft Bing Translator v3** (`ttranslatev3` có LLM, ≤ 880 ký tự/lô, tự làm mới token) → Google GTX → **MyMemory**. Chỉ ghi cache đĩa (`subtitles_cache/`, tối đa 100 video) khi dịch thực sự thành công, và cache RAM JS chỉ trả về khi `status === 'ready'`.
2. **Bảo toàn ngôn ngữ gốc cho Song ngữ:** Luôn ưu tiên chọn track ngôn ngữ nói gốc làm `source`, tách độc lập **Hiện phụ đề Vietsub** và **Hiện phụ đề gốc** (mỗi khung chỉnh màu, cỡ chữ, nền và kéo thả khóa biên trong `#movie_player`, lưu tọa độ `%` vào `config.json`).
3. **Gắn nút trên thanh player Delhi Modern:** Luôn chèn nút tùy chỉnh vào `(insertBeforeEl && insertBeforeEl.parentNode) || rightControls` với kích thước chip tròn `34×34px` để không che nhãn `4K` hay các nút bên cạnh.
4. **Cô lập cuộn Sidebar & làm sạch phụ đề:** Thay `el.scrollIntoView()` bằng `list.scrollTo(...)` để auto-scroll không làm cuộn trang YouTube bên ngoài; xóa sạch ký tự `>>` / `>>>` từ phụ đề ASR; tách nút tua `▶` sang bên phải mỗi dòng để copy text thoải mái; hỗ trợ xuất `.srt`/`.vtt`/`.txt` qua Rust IPC vào thư mục Downloads và tách riêng menu **Subtitles**.

---

## Vấn đề 18: Whisper AI cuốn chiếu toàn video qua MSE Tap, ghép mảnh WebM & ưu tiên phụ đề nguồn

### Phát hiện & Cách xử lý (`src/stt.rs`, `src/subtitle.rs`, `assets/scripts/adblock_inject.js`, `assets/scripts/vietsub.js`)
1. **Dịch cuốn chiếu cả video không bị ngắt ở giây 40:** Tải âm thanh từ `IOS` InnerTube bị lỗi `403` PO-Token sau ~35–40 giây (~10 câu đầu). Đã chuyển sang trích luồng âm thanh ngay từ `#movie_player` gốc qua `MediaSource.prototype.addSourceBuffer` **và** `ManagedMediaSource.prototype.addSourceBuffer` (WKWebView dùng `ManagedMediaSource` + `audio/webm; codecs="opus"`), gắn cờ `__ytMacHybridMs = true` để bỏ qua Fast Player, giải mã bằng `AudioContext.decodeAudioData()` → PCM 16 kHz gửi qua IPC.
2. **Lỗi `Decoding failed` từ giây thứ 20 do mảnh WebM bị cắt nhỏ:** YouTube chia mỗi WebM Cluster 10s thành ~12 lần `appendBuffer`; các mảnh nối tiếp không có header `0x1F 0x43 0xB6 0x75`. Logic cũ gán nhầm timestamp rồi loại trùng làm rách Cluster. Đã sửa bằng cách chỉ mở segment mới khi gặp header thực (`0x1F 0x43 0xB6 0x75` hoặc `tfdt`), nối nguyên vẹn mọi mảnh tiếp theo vào `activeChunk.parts`, chỉ giải mã khi Cluster đã hoàn tất, và ghép đuôi 1.5s PCM (`48 KB`) giữa các cửa sổ (ưu tiên câu đầy đủ hơn khi gộp vùng chồng lấn).
3. **Kiểm soát chặt RAM & tắt trên Live Stream:** `WhisperSttEngine` chỉ tải 1 lần `ggml-tiny-q5_1.bin` (~31 MB), lazy-load `WhisperContext` (Metal GPU trên macOS), giải phóng `WhisperState` ngay sau mỗi cửa sổ, tự động xả toàn bộ mô hình sau 60 giây nhàn rỗi (hoặc khi tắt phụ đề / bấm menu), và tắt hoàn toàn Whisper + MSE Tap trên video đang phát trực tiếp (`isLiveStream()` / `.ytp-live`).
4. **Đa ngôn ngữ & ưu tiên phụ đề thủ công hơn ASR:** Bổ sung dropdown **Ngôn ngữ nguồn** động theo từng video (`Auto detect` + các track thực tế) và **Ngôn ngữ đích** (13 ngôn ngữ, mặc định Tiếng Việt), tự động bỏ qua dịch khi nguồn và đích giống nhau. Luôn ưu tiên track thủ công hơn ASR (khắc phục MV như `SX_ViT4Ra7k` bị ASR nhận diện nhầm tiếng hát thành tiếng Indonesia `a.id`) và khớp chuẩn các biến thể tiếng Trung (`zh` / `zh-CN` ↔ `zh-Hans` / `zh-Hant`).




