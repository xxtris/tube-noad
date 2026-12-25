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
