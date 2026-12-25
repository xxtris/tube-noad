# TubeNoad — Tài liệu các vấn đề kỹ thuật & Cách xử lý

Tài liệu này ghi lại toàn bộ các lỗi thực tế đã phát sinh trong quá trình xây dựng và kiểm thử **TubeNoad** trên macOS (`WKWebView` + Rust), nguyên nhân gốc và cách giải quyết đã được kiểm chứng bằng số liệu đo trực tiếp.

---

## Vấn đề 1: Quảng cáo video & màn hình tĩnh "Sponsored" (end-card) vẫn lọt qua khi chuyển video

### Triệu chứng
* Khi mở video từ trang tìm kiếm/đề xuất (SPA navigation), trình phát vẫn hiển thị màn hình quảng cáo tĩnh (*"Sponsored / Visit site"*) kèm nút **Skip >|** dù đã lọc `ytInitialPlayerResponse`.

### Nguyên nhân gốc
1. Khi điều hướng nội bộ (SPA), YouTube tải dữ liệu video qua `fetch` (`Response.prototype.text()` / `.json()`) hoặc `XMLHttpRequest` và bọc `adPlacements` / `playerAds` sâu bên trong mảng hoặc object con (`playerResponse`, `response`, `contents`), nên bộ lọc chỉ kiểm tra ở tầng ngoài cùng bị sót.
2. Màn hình quảng cáo tĩnh/end-card không phải lúc nào cũng mang class `.ad-showing` mà có thể dùng `.ad-interrupting` hoặc `.ytp-ad-player-overlay`.
3. Nút **Skip** có nhiều biến thể selector và đôi khi bỏ qua lệnh `.click()` đơn thuần nếu không có chuỗi sự kiện chuột.

### Cách xử lý (`assets/scripts/adblock_inject.js`)
* Viết hàm đệ quy `pruneAdsDeep(node)` quét sâu các khóa lồng nhau trên cả `ytInitialPlayerResponse`, `JSON.parse`, `Response.prototype.json` và `Response.prototype.text`.
* Mở rộng nhận diện trạng thái quảng cáo (`ad-showing`, `ad-interrupting`, `.ytp-ad-player-overlay`, `.ytp-skip-ad-button`, `.ytp-ad-visit-advertiser-button`).
* Mô phỏng chuỗi sự kiện thật (`pointerdown` → `mousedown` → `pointerup` → `mouseup` → `click`) và tự động lưu/khôi phục trạng thái `video.muted` + `playbackRate` ngay khi quảng cáo kết thúc.

---

## Vấn đề 2: Thông báo "Experiencing interruptions?" và bị phạt delay 3–5 giây mỗi lần mở video

### Triệu chứng
* Mỗi khi mở một video mới, trình phát bị treo 3–5 giây, đôi khi reset `currentTime` về `0.00` ở trạng thái `ad-created paused-mode`, và hiện khung đen *"Experiencing interruptions? Find out why"* ở góc dưới màn hình.

### Nguyên nhân gốc (kiểm chứng bằng `--test-url`)
1. **Gán mảng rỗng `[]` thay vì xóa khóa (`delete`):** Khi gán `adPlacements = []`, `playerAds = []`, `adSlots = []`, trình phát YouTube vẫn nhìn thấy sự tồn tại của thuộc tính quảng cáo, khởi tạo trạng thái `ad-created`, rồi chờ hết thời lượng quảng cáo ảo trước khi phát (hoặc đứng luôn ở `t=0.00`).
2. **Chặn cứng tầng mạng (`WKContentRuleList`) & giả lập `{}` cho `fetch`/`XHR`:** YouTube nhúng thẻ `<script>`/`<img>` mồi tới `doubleclick.net`, `googlesyndication.com`, `/youtubei/v1/log_event`, `/api/stats/atr`. Khi WebKit trả lỗi mạng (`onerror`) hoặc `fetch`/`XHR` trả về `{}` giả lập, YouTube lập tức nhận diện có Adblock và kích hoạt phạt delay + hiện cảnh báo.
3. **Phát hiện monkey-patch qua `Function.prototype.toString`:** Khi ghi đè trực tiếp `JSON.parse`, `Response.prototype.json/text`, YouTube có thể kiểm tra `.toString()` không chứa `[native code]`.
4. **Thẻ DOM mới của thông báo:** YouTube chuyển thông báo sang web component `<yt-ephemeral-actions class="ytEphemeralActionsHost">` bọc `<snackbar-view-model>` (`.snackbarViewModelHost` / `.snackbarViewModelEngagementBarWrapper`) thay vì `tp-yt-paper-toast` cũ; bản tiếng Việt hiển thị chuỗi *"Bạn đang gặp sự cố gây gián đoạn?"* và không có thẻ `<a>` bên trong.

### Cách xử lý đã kiểm chứng
1. **Dùng `delete node[key]`** cho `adPlacements`, `playerAds`, `adSlots`, `adBreakHeartbeatParams`, `adBreakParams`, `adParams` (giống cơ chế `json-prune` của uBlock Origin), kể cả trên `XMLHttpRequest.prototype.response` cho SPA `responseType = 'json'`.
2. **Ngụy trang `[native code]`** bằng `WeakMap` + `Function.prototype.toString` (`maskAsNative`) cho mọi hàm native bị hook.
3. **Chỉ giữ luật CSS trong `assets/content_rules.json`** (không chặn cứng mạng với `doubleclick.net`, `googlesyndication.com`, `/youtubei/v1/log_event`, `/api/stats/atr`, và **không** ẩn `#player-ads`).
4. **Ẩn trực tiếp bằng CSS & JS** các thẻ `<yt-ephemeral-actions>`, `.ytEphemeralActionsHost`, `<snackbar-view-model>` và `.snackbarViewModelEngagementBarWrapper` (khớp cả từ khóa `"gián đoạn"` cho tiếng Việt).

### Kết quả đo thực tế (video `Ct6BUPvE2sM`)
* **Trước khi sửa:** `[+2344ms]` phát tạm → `[+7730ms]` hiện `SNACKBAR-VIEW-MODEL` → `[+12502ms]` bị dừng về `t=0.00` (`ad-created`, `paused-mode`).
* **Sau khi sửa:** `[+1956ms]` bắt đầu phát mượt → `[+12502ms]` đang phát ở `t=11.25s`, `ad=false`, `interrupt=false`, không có `ad-created`.

---

## Vấn đề 3: SponsorBlock tua nhầm khi quảng cáo đang chạy

### Triệu chứng
* Khi quảng cáo dự phòng chưa kịp bị skip, SponsorBlock đọc `video.currentTime` của chính video quảng cáo (trùng mốc `intro` của video chính) và hiện thông báo `"Đã bỏ qua: intro"` đè lên màn hình quảng cáo.

### Cách xử lý (`assets/scripts/sponsorblock.js`)
* Xuất hàm kiểm tra `window.__YT_MAC_IS_AD_ACTIVE__()` từ `adblock_inject.js`.
* Trong `checkAndSkip()` của SponsorBlock, thoát sớm nếu `window.__YT_MAC_IS_AD_ACTIVE__()` trả về `true`.

---

## Vấn đề 4: Thẻ "Sponsored" ngoài trang chủ để lại ô trống trên lưới video

### Triệu chứng
* Khi chỉ ẩn `ytd-ad-slot-renderer` bằng `display: none`, phần tử bọc ngoài `ytd-rich-item-renderer` vẫn chiếm diện tích trên grid trang chủ YouTube.

### Cách xử lý
* Tiêm CSS dùng bộ chọn `:has()` trong `adblock_inject.js`:
  ```css
  ytd-rich-item-renderer:has(ytd-ad-slot-renderer),
  ytd-rich-item-renderer:has(ad-slot-renderer) {
    display: none !important;
  }
  ```

---

## Vấn đề 5: Quy trình kiểm thử khách quan thay vì phỏng đoán

### Vấn đề
* Thay đổi script chặn quảng cáo mà chỉ nhìn code rất khó biết YouTube có phạt delay ngầm hay đổi thẻ DOM hay không.

### Cách xử lý (`src/main.rs`)
* Tích hợp cờ CLI `--test-url <URL>` cùng kênh IPC `debug_log`:
  * Đo chính xác thời gian từ lúc mở trang tới khi `video.currentTime > 0.5`.
  * Ghi nhận mọi sự kiện `AD_SHOWING`, `INTERRUPTION_DETECTED` (kèm tên thẻ DOM thực tế) và `FINAL_STATE` (kiểm tra `playerClass`, `currentTime`, `readyState`) rồi tự thoát sau 14 giây.

---

## Vấn đề 6: Xử lý logo macOS (tách nền trắng & hiển thị icon trên Dock)

### Vấn đề
1. Ảnh logo gốc dạng `.jpg` có nền trắng ngoài tấm khiên; nếu xóa trắng toàn ảnh sẽ làm thủng luôn nền trắng bên trong tấm khiên.
2. Khi chạy binary Rust trực tiếp (`cargo run`) mà chưa đóng gói `.app`, macOS Dock hiển thị icon mặc định của terminal thay vì logo app.

### Cách xử lý
1. Dùng thuật toán **BFS flood-fill từ 4 cạnh ảnh** (CoreGraphics / Swift) để chỉ làm trong suốt phần nền trắng bao ngoài, giữ nguyên 100% chi tiết màu trắng bên trong khiên, rồi căn giữa vào khung `1024×1024` (lề 6%) xuất ra `assets/icon.png`.
2. Dùng `sips` + `iconutil` sinh đủ kích thước Retina vào `assets/icon.icns` và khai báo `icon = ["assets/icon.icns"]` trong `Cargo.toml`.
3. Gắn icon runtime trên Dock trong `src/main.rs` qua `objc2-app-kit`:
   ```rust
   NSApplication::sharedApplication(mtm).setApplicationIconImage(Some(&image));
   ```

---

## Vấn đề 7: Google Login bị chặn hoặc thiếu phím tắt Copy/Paste trong `WKWebView`

### Nguyên nhân & Cách xử lý
* **Google OAuth:** Đặt `User-Agent` chuẩn Safari macOS (`Version/18.0 Safari/605.1.15`) trong `WebViewBuilder::with_user_agent` để Google không chặn đăng nhập.
* **Copy/Paste (`Cmd+C`, `Cmd+V`, `Cmd+A`):** Trên macOS, `WKWebView` yêu cầu ứng dụng phải khai báo `Edit` submenu chuẩn với các `PredefinedMenuItem` (`cut`, `copy`, `paste`, `select_all`, `undo`, `redo`) trong `muda` thì phím tắt chỉnh sửa văn bản mới hoạt động.
