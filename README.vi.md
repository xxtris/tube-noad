# TubeNoad

[English](README.md) | **Tiếng Việt**

**TubeNoad** là ứng dụng desktop **macOS & Windows** viết bằng **Rust** (dùng `WKWebView` trên macOS và `WebView2` trên Windows qua `tao` + `wry`) giúp xem YouTube không quảng cáo nhưng vẫn giữ nguyên **100% giao diện (UI) và tính năng gốc của YouTube** (đăng nhập Google, đề xuất, bình luận, Shorts, Live Chat, 4K/HDR, Picture-in-Picture, điều khiển phím Media).

## Tải xuống (Bản build mới nhất)

Mọi bản build mới từ GitHub Actions đều được tự động cập nhật trực tiếp vào 2 đường dẫn dưới đây:

| Nền tảng | File tải xuống | Hướng dẫn nhanh |
|---|---|---|
| **macOS (Apple Silicon)** | [TubeNoad-macOS-arm64.zip](https://github.com/xxtris/tube-noad/releases/latest/download/TubeNoad-macOS-arm64.zip) | Giải nén, kéo `TubeNoad.app` vào `/Applications` |
| **Windows (x64)** | [TubeNoad-Windows-x64.zip](https://github.com/xxtris/tube-noad/releases/latest/download/TubeNoad-Windows-x64.zip) | Giải nén và chạy `TubeNoad.exe` |

> Xem tất cả các phiên bản tại [GitHub Releases](https://github.com/xxtris/tube-noad/releases).
>
> **Phiên bản Mobile & Android TV:** Cần bản cho **Android, iOS hoặc Android TV (Xiaomi Mi Box S)**? Xem repo **[TubeNoadMobileTV](https://github.com/xxtris/tube-noad-mtv)**.

## Kiến trúc & Cơ chế hoạt động

1. **Hybrid Fast Player + Chuyển giao mượt Instant-Start Handoff (`src/innertube.rs` + `assets/scripts/hybrid_player.js`):**
   * Giữ nguyên Trang chủ, Tìm kiếm, Đề xuất, Bình luận và Đăng nhập Google của YouTube, đồng thời khởi phát video ngay trong **~1.5–2.5 giây** bằng trình phát **HTML5 MediaSource (MSE) + `sidx`** có giao diện SVG chuẩn YouTube nhận luồng từ Rust `IOS` InnerTube qua IPC (không dính CORS/ATS, không quảng cáo, vượt qua đoạn phạt đệm chậm 5–10 giây của YouTube Web).
   * Trong lúc bạn xem ~8–12 giây đầu, `#movie_player` gốc đệm ngầm (tắt tiếng) phía sau; khi sẵn sàng (`readyState = 4` + đệm sẵn ≥ 2.5s), TubeNoad khóa pha (`≤ 45ms`) và **crossfade âm thanh + hình ảnh 180ms (`cos`/`sin` equal-power)** sang video gốc đang chạy ngay bên dưới (không chớp đen, không dính lỗi `403` PO Token ở giây 40, giữ đủ lịch sử xem & phụ đề).
   * Hỗ trợ đầy đủ: **Phụ đề CC (`C`)**, **Chế độ chiếu rạp (`T`)**, **Fullscreen (`F`, giữ nguyên xuyên suốt lúc chuyển giao)**, **PiP**, Chất lượng/Tốc độ, SponsorBlock và công tắc bật/tắt trong menu **AdBlock**.
2. **Tầng WebKit Native (`src/blocker.rs` + `assets/content_rules.json`):**
   * Nạp `WKContentRuleList` trực tiếp vào `WKUserContentController` trên macOS để ẩn banner, thẻ tài trợ và bật chế độ Fullscreen gốc.
   * Không chặn cứng tên miền mạng ở tầng WebKit để tránh kích hoạt bẫy `onerror` Anti-Adblock của YouTube.
2. **Tầng Lọc JSON & Chống Anti-Adblock (`assets/scripts/adblock_inject.js`):**
   * Tiêm ở thời điểm `AtDocumentStart` (chạy trước JavaScript của YouTube).
   * Dùng kỹ thuật `delete` đệ quy (tương tự `json-prune` của uBlock Origin) xóa `adPlacements`, `playerAds`, `adSlots`, `adBreakHeartbeatParams` trên `ytInitialPlayerResponse`, `JSON.parse`, `Response.prototype.json`, `Response.prototype.text` và `XMLHttpRequest.prototype.response`.
   * Ngụy trang `Function.prototype.toString` (`maskAsNative`) để vượt qua kiểm tra `[native code]` của YouTube.
   * Cơ chế dự phòng (fallback): tự động tắt tiếng, tua nhanh, gửi chuỗi sự kiện click thật lên nút **Skip Ad**, khôi phục âm thanh sau quảng cáo, ẩn ô trống thẻ Sponsored (`:has()`) và xóa khung thông báo gián đoạn (`<yt-ephemeral-actions>`, `<snackbar-view-model>`).
3. **Tầng SponsorBlock (`src/sponsorblock.rs` + `assets/scripts/sponsorblock.js`):**
   * Backend Rust gọi API `sponsor.ajay.app` bằng SHA-256 hash prefix (bảo vệ quyền riêng tư), cache trong bộ nhớ và tự động tua qua các đoạn nhà tài trợ, tự quảng cáo, nhắc tương tác, intro, outro.
4. **Phụ đề Dịch đa ngôn ngữ, Whisper AI Offline & Sidebar theo thời gian (`src/subtitle.rs` + `src/stt.rs` + `assets/scripts/vietsub.js`):**
   * Menu **`Subtitles`** tách riêng khỏi AdBlock và nút icon `#bdff04` gọn gàng trên cả thanh điều khiển gốc YouTube lẫn Fast Player.
   * **Chọn Ngôn ngữ nguồn & Ngôn ngữ đích linh hoạt:** Dropdown **Ngôn ngữ nguồn** động theo từng video (`Auto detect` + danh sách track phụ đề thực tế của video, luôn ưu tiên phụ đề thủ công hơn ASR nhận diện nhầm) và dropdown **Ngôn ngữ đích** (mặc định Tiếng Việt, hỗ trợ 13 ngôn ngữ). Tự động bỏ qua bước dịch khi nguồn và đích giống nhau.
   * **Chuỗi dịch 4 tầng miễn phí tự động dự phòng:** Track ngôn ngữ đích thủ công / dịch tự động gốc của YouTube (`&tlang=<lang>`) → **Microsoft Bing Translator v3 (LLM)** → Google Translate GTX → **MyMemory**, ưu tiên dịch đúng đoạn đang xem theo con trỏ phát và lưu cache đĩa cục bộ theo `(video_id, source, target)` (`subtitles_cache/`, tối đa 100 file, tải lại `0ms`).
   * **Whisper AI cuốn chiếu toàn video (không có CC):** Tự động tải 1 lần mô hình `ggml-tiny-q5_1.bin` (~31 MB) về ổ đĩa, lấy luồng âm thanh trực tiếp từ bộ đệm `ManagedMediaSource` / `MediaSource` của `#movie_player` (`audio/webm` Opus & `audio/mp4` AAC, ghép mảnh Cluster không mất byte, giới hạn ≤ 18 MB RAM), nghe trước tới 120 giây với chồng lấn 1.5s PCM bằng Apple Metal GPU / CPU, tự giải phóng RAM sau 60 giây nhàn rỗi (hoặc bấm tay trên menu) và tự động tắt trên video Live.
   * **2 khung phụ đề độc lập (Phụ đề gốc & Phụ đề dịch):** Bật/tắt độc lập, chỉnh riêng màu chữ, cỡ chữ, màu nền & độ mờ, **kéo thả (drag & drop)** tự do trong khung video và lưu vị trí cho lần mở sau.
   * **Sidebar phụ đề theo timestamp:** Chuyển vị trí **Bên phải ↔ Ngay bên dưới video**, nút **Song ngữ** riêng, nút **đảo dòng nổi bật (`⇅`)**, nút **`▶`** bên phải từng dòng để tua (bôi đen copy thoải mái không tua nhầm), auto-scroll cô lập không làm nhảy trang ngoài, và **Xuất file `.srt` / `.vtt` / `.txt`** trực tiếp vào thư mục Downloads.

### Demo Dịch phụ đề & Sidebar

| Phụ đề song ngữ & Popup cấu hình | Sidebar phụ đề theo thời gian |
|---|---|
| ![Phụ đề song ngữ và popup cấu hình](docs/images/subtitle-settings-demo.jpg) | ![Sidebar phụ đề theo thời gian](docs/images/subtitle-sidebar-demo.jpg) |
5. **Trải nghiệm bản địa & Theo dõi lỗi cục bộ (`src/menu.rs`, `src/config.rs`, `src/tracker.rs`):**
   * Thanh menu macOS/Windows đầy đủ (`Cmd`/`Ctrl`, bật/tắt AdBlock, SponsorBlock, Fast Player, Ẩn Shorts), hỗ trợ mở trực tiếp **YouTube Music / YouTube Kids / YouTube Studio** trong app kèm nút **Back / Forward** trên thanh điều hướng, logo riêng trên Dock/Titlebar/Taskbar, và lưu profile WebView2 cố định tại `%APPDATA%\tubenoad\webview2` trên Windows.
   * **Tracking cục bộ (`ad_events.jsonl`):** Tự động ghi nhận sự kiện mỗi khi quảng cáo lọt qua (`ad_shown`), cảnh báo Anti-Adblock (`interruption_detected`, `enforcement_popup`) hoặc bị trễ phát ≥ 4 giây (`playback_delay`) vào file cục bộ (`~/Library/Application Support/tubenoad/ad_events.jsonl` trên macOS, `%APPDATA%\tubenoad\ad_events.jsonl` trên Windows; xoay vòng tự động ở 2 MB). Không gửi dữ liệu ra máy chủ bên ngoài.

## Hướng dẫn cài đặt, chạy & đóng gói

### Yêu cầu
* **macOS** (Apple Silicon / Intel — dùng `WKWebView` có sẵn) hoặc **Windows 10/11** (dùng WebView2 có sẵn)
* Rust toolchain (`brew install rust` trên macOS hoặc [rustup](https://rustup.rs))
* `cmake` (`brew install cmake` trên macOS — cần để biên dịch `whisper-rs-sys`)

### Chạy & Kiểm thử
```bash
cargo test
cargo run --release
```

### Đóng gói cục bộ
* **macOS (`TubeNoad.app`):**
  ```bash
  ./scripts/package_app.sh
  # Kết quả: dist/TubeNoad.app
  ```
* **Windows (`TubeNoad.exe`):**
  ```powershell
  cargo build --release
  # Kết quả: target\release\tubenoad.exe
  ```

## Tài liệu xử lý sự cố & kinh nghiệm kỹ thuật
Xem chi tiết toàn bộ các vấn đề thực tế đã gặp và cách khắc phục tại [docs/TROUBLESHOOTING.vi.md](docs/TROUBLESHOOTING.vi.md) ([English](docs/TROUBLESHOOTING.md)).
