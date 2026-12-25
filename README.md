# TubeNoad

**TubeNoad** là ứng dụng desktop macOS & Windows viết bằng **Rust** (dùng `WKWebView` trên macOS và `WebView2` trên Windows qua `tao` + `wry`) giúp xem YouTube không quảng cáo nhưng vẫn giữ nguyên **100% giao diện (UI) và tính năng gốc của YouTube** (đăng nhập Google, đề xuất, bình luận, Shorts, Live Chat, 4K/HDR, Picture-in-Picture, điều khiển phím Media).

## Tải xuống (Bản build mới nhất)

Mọi bản build mới từ GitHub Actions đều được tự động cập nhật trực tiếp vào 2 đường dẫn dưới đây:

| Nền tảng | File tải xuống | Hướng dẫn nhanh |
|---|---|---|
| **macOS (Apple Silicon)** | [TubeNoad-macOS-arm64.zip](https://github.com/xxtris/tube-noad/releases/latest/download/TubeNoad-macOS-arm64.zip) | Giải nén, kéo `TubeNoad.app` vào `/Applications` |
| **Windows (x64)** | [TubeNoad-Windows-x64.zip](https://github.com/xxtris/tube-noad/releases/latest/download/TubeNoad-Windows-x64.zip) | Giải nén và chạy `TubeNoad.exe` |

> Xem tất cả các phiên bản tại [GitHub Releases](https://github.com/xxtris/tube-noad/releases).

## Kiến trúc & Cơ chế hoạt động

1. **Tầng WebKit Native (`src/blocker.rs` + `assets/content_rules.json`):**
   * Nạp `WKContentRuleList` trực tiếp vào `WKUserContentController` để ẩn banner, thẻ tài trợ và bật chế độ Fullscreen gốc.
   * Không chặn cứng tên miền mạng ở tầng WebKit để tránh kích hoạt bẫy `onerror` Anti-Adblock của YouTube.
2. **Tầng Lọc JSON & Chống Anti-Adblock (`assets/scripts/adblock_inject.js`):**
   * Tiêm ở thời điểm `AtDocumentStart` (chạy trước JavaScript của YouTube).
   * Dùng kỹ thuật `delete` đệ quy (tương tự `json-prune` của uBlock Origin) xóa các trường `adPlacements`, `playerAds`, `adSlots`, `adBreakHeartbeatParams` trên `ytInitialPlayerResponse`, `JSON.parse`, `Response.prototype.json`, `Response.prototype.text`.
   * Ngụy trang `Function.prototype.toString` (`maskAsNative`) để vượt qua kiểm tra `[native code]` của YouTube.
   * Cơ chế dự phòng (fallback): tự động tắt tiếng, tua nhanh, gửi chuỗi sự kiện click thật lên nút **Skip Ad**, khôi phục âm thanh sau quảng cáo và ẩn khung `snackbar-view-model` nếu xuất hiện.
   * Ẩn thẻ Sponsored ngoài trang chủ/tìm kiếm cùng khung cha (`:has()`) để không để lại ô trống.
3. **Tầng SponsorBlock (`src/sponsorblock.rs` + `assets/scripts/sponsorblock.js`):**
   * Backend Rust gọi API `sponsor.ajay.app` bằng SHA-256 hash prefix (bảo vệ quyền riêng tư), cache trong bộ nhớ và gửi mốc thời gian qua IPC để tự động tua qua đoạn nhà tài trợ, tự quảng cáo, intro, outro.
4. **Trải nghiệm bản địa & Theo dõi lỗi quảng cáo (`src/menu.rs`, `src/config.rs`, `src/tracker.rs`):**
   * Thanh menu đầy đủ (Navigate, AdBlock toggles, Window), logo riêng trên Dock/Taskbar.
   * **Tracking cục bộ (`ad_events.jsonl`):** Tự động ghi nhận sự kiện mỗi khi quảng cáo lọt qua (`ad_shown`), cảnh báo Anti-Adblock (`interruption_detected`, `enforcement_popup`) hoặc bị phạt delay > 4 giây (`playback_delay`) vào file cục bộ (`~/Library/Application Support/tubenoad/ad_events.jsonl` trên macOS, `%APPDATA%\tubenoad\ad_events.jsonl` trên Windows; xoay vòng tự động ở 2 MB). Mở/xóa trực tiếp từ menu **AdBlock**.
   * Lưu cấu hình người dùng tại `~/Library/Application Support/tubenoad/config.json`.

## Cấu trúc thư mục

```text
TubeNoad/
├── Cargo.toml
├── README.md
├── docs/
│   └── TROUBLESHOOTING.md         # Tổng hợp các lỗi đã gặp & cách xử lý
├── assets/
│   ├── icon.png                   # Icon trong suốt 1024x1024 (Dock runtime)
│   ├── icon.icns                  # Bộ icon Retina macOS (.app bundle)
│   ├── content_rules.json         # Quy tắc CSS WKContentRuleList
│   └── scripts/
│       ├── adblock_inject.js      # Lọc JSON, chống Anti-Adblock & fallback skip
│       └── sponsorblock.js        # Giao tiếp IPC & tua quảng cáo tài trợ
└── src/
    ├── main.rs                    # Event loop, WebView, Dock icon, IPC, --test-url
    ├── blocker.rs                 # Nạp WKContentRuleList qua objc2-web-kit
    ├── sponsorblock.rs            # Client API SponsorBlock (reqwest + tokio)
    ├── menu.rs                    # Thanh menu macOS (muda)
    └── config.rs                  # Đọc/ghi cấu hình JSON
```

## Hướng dẫn cài đặt, chạy & kiểm thử

### Yêu cầu
* **macOS** (Apple Silicon / Intel — dùng `WKWebView` có sẵn) hoặc **Windows 10/11** (dùng WebView2 có sẵn)
* Rust toolchain (`brew install rust` trên macOS hoặc `rustup`)

### Chạy ứng dụng
```bash
cargo run --release
```

### Đóng gói
* **macOS (`TubeNoad.app`):**
  ```bash
  ./scripts/package_app.sh
  # Kết quả: dist/TubeNoad.app
  ```
* **Windows (`TubeNoad.exe`):**
  ```powershell
  cargo build --release
  # Kết quả: target\release\tubenoad.exe (đã nhúng icon assets/icon.ico & ẩn cửa sổ console)
  ```

### Tự động build qua GitHub Actions
Workflow [`.github/workflows/build.yml`](.github/workflows/build.yml) tự động chạy `cargo test` và đóng gói:
* `TubeNoad-macOS-arm64.zip` (`TubeNoad.app` đã ký ad-hoc)
* `TubeNoad-Windows-x64.zip` (`TubeNoad.exe`)

Mỗi khi push tag dạng `v*` (ví dụ `git tag v0.1.0 && git push origin v0.1.0`), GitHub Actions sẽ tự động tạo **GitHub Release** đính kèm sẵn cả 2 bản cài đặt.

## Tài liệu xử lý sự cố & kinh nghiệm kỹ thuật
Xem chi tiết toàn bộ các vấn đề thực tế đã gặp (quảng cáo Sponsored SPA, cảnh báo *"Experiencing interruptions?"*, phạt delay 3–5 giây, tách nền icon macOS...) và cách khắc phục tại [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).
