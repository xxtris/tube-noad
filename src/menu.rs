use crate::config::AppConfig;
use muda::accelerator::{Accelerator, Code, Modifiers};
use muda::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};

#[cfg(target_os = "macos")]
const PRIMARY_MOD: Modifiers = Modifiers::META;

#[cfg(not(target_os = "macos"))]
const PRIMARY_MOD: Modifiers = Modifiers::CONTROL;

pub struct AppMenus {
    pub menu: Menu,
    pub go_home: MenuItem,
    pub go_back: MenuItem,
    pub go_forward: MenuItem,
    pub reload: MenuItem,
    pub toggle_adblock: CheckMenuItem,
    pub toggle_sponsorblock: CheckMenuItem,
    pub toggle_hybrid_player: CheckMenuItem,
    pub toggle_hide_shorts: CheckMenuItem,
    pub toggle_ad_tracking: CheckMenuItem,
    pub open_ad_log: MenuItem,
    pub clear_ad_log: MenuItem,
    pub clear_browser_cache: MenuItem,
    // Dedicated Subtitles menu items
    pub toggle_vietsub: CheckMenuItem,
    pub toggle_orig_sub: CheckMenuItem,
    pub toggle_sub_sidebar: CheckMenuItem,
    pub open_sub_cache_dir: MenuItem,
    pub clear_sub_cache: MenuItem,
    pub unload_whisper: MenuItem,
}

pub fn build_menu_bar(config: &AppConfig) -> AppMenus {
    let menu = Menu::new();

    // App / File Menu
    #[cfg(target_os = "macos")]
    {
        let app_menu = Submenu::new("TubeNoad", true);
        let _ = app_menu.append_items(&[
            &PredefinedMenuItem::about(Some("About TubeNoad"), None),
            &PredefinedMenuItem::separator(),
            &PredefinedMenuItem::hide(None),
            &PredefinedMenuItem::hide_others(None),
            &PredefinedMenuItem::show_all(None),
            &PredefinedMenuItem::separator(),
            &PredefinedMenuItem::quit(None),
        ]);
        let _ = menu.append(&app_menu);
    }

    #[cfg(not(target_os = "macos"))]
    {
        let file_menu = Submenu::new("File", true);
        let _ = file_menu.append_items(&[&PredefinedMenuItem::quit(None)]);
        let _ = menu.append(&file_menu);
    }

    // Edit Menu (required on macOS for Cmd+C / Cmd+V / Cmd+A inside WebView inputs)
    #[cfg(target_os = "macos")]
    {
        let edit_menu = Submenu::new("Edit", true);
        let _ = edit_menu.append_items(&[
            &PredefinedMenuItem::undo(None),
            &PredefinedMenuItem::redo(None),
            &PredefinedMenuItem::separator(),
            &PredefinedMenuItem::cut(None),
            &PredefinedMenuItem::copy(None),
            &PredefinedMenuItem::paste(None),
            &PredefinedMenuItem::select_all(None),
        ]);
        let _ = menu.append(&edit_menu);
    }

    // Navigate Menu
    let nav_menu = Submenu::new("Navigate", true);
    let go_home = MenuItem::new(
        "Home",
        true,
        Some(Accelerator::new(
            Some(PRIMARY_MOD | Modifiers::SHIFT),
            Code::KeyH,
        )),
    );
    let go_back = MenuItem::new(
        "Back",
        true,
        Some(Accelerator::new(Some(PRIMARY_MOD), Code::BracketLeft)),
    );
    let go_forward = MenuItem::new(
        "Forward",
        true,
        Some(Accelerator::new(Some(PRIMARY_MOD), Code::BracketRight)),
    );
    let reload = MenuItem::new(
        "Reload",
        true,
        Some(Accelerator::new(Some(PRIMARY_MOD), Code::KeyR)),
    );
    let _ = nav_menu.append_items(&[
        &go_home,
        &PredefinedMenuItem::separator(),
        &go_back,
        &go_forward,
        &PredefinedMenuItem::separator(),
        &reload,
    ]);

    // AdBlock & Features Menu
    let features_menu = Submenu::new("AdBlock", true);
    let toggle_adblock = CheckMenuItem::new(
        "Chặn quảng cáo YouTube",
        true,
        config.adblock_enabled,
        None,
    );
    let toggle_sponsorblock = CheckMenuItem::new(
        "Tự động bỏ qua tài trợ (SponsorBlock)",
        true,
        config.sponsorblock_enabled,
        None,
    );
    let toggle_hybrid_player = CheckMenuItem::new(
        "Chế độ phát siêu tốc (Instant-Start Handoff)",
        true,
        config.hybrid_player_enabled,
        None,
    );
    let toggle_hide_shorts = CheckMenuItem::new("Ẩn mục Shorts", true, config.hide_shorts, None);
    let toggle_ad_tracking = CheckMenuItem::new(
        "Ghi log quảng cáo / Anti-Adblock",
        true,
        config.ad_tracking_enabled,
        None,
    );
    let open_ad_log = MenuItem::new("Mở file log quảng cáo (ad_events.jsonl)", true, None);
    let clear_ad_log = MenuItem::new("Xóa log quảng cáo", true, None);
    let clear_browser_cache = MenuItem::new(
        "Xóa cache trình duyệt (Clear Cache & Cookies)",
        true,
        None,
    );
    let _ = features_menu.append_items(&[
        &toggle_adblock,
        &toggle_sponsorblock,
        &toggle_hybrid_player,
        &PredefinedMenuItem::separator(),
        &toggle_hide_shorts,
        &PredefinedMenuItem::separator(),
        &toggle_ad_tracking,
        &open_ad_log,
        &clear_ad_log,
        &PredefinedMenuItem::separator(),
        &clear_browser_cache,
    ]);

    // Subtitles Menu (separated from AdBlock)
    let subtitles_menu = Submenu::new("Subtitles", true);
    let toggle_vietsub = CheckMenuItem::new(
        "Hiện phụ đề dịch",
        true,
        config.subtitle.enabled,
        None,
    );
    let toggle_orig_sub = CheckMenuItem::new(
        "Hiện phụ đề gốc",
        true,
        config.subtitle.bilingual,
        None,
    );
    let toggle_sub_sidebar = CheckMenuItem::new(
        "Mở Sidebar phụ đề",
        true,
        config.subtitle.sidebar_open,
        None,
    );
    let open_sub_cache_dir = MenuItem::new("Mở thư mục cache phụ đề", true, None);
    let clear_sub_cache = MenuItem::new("Xóa cache phụ đề", true, None);
    let unload_whisper = MenuItem::new("Giải phóng RAM mô hình Whisper", true, None);
    let _ = subtitles_menu.append_items(&[
        &toggle_orig_sub,
        &toggle_vietsub,
        &toggle_sub_sidebar,
        &PredefinedMenuItem::separator(),
        &open_sub_cache_dir,
        &clear_sub_cache,
        &PredefinedMenuItem::separator(),
        &unload_whisper,
    ]);

    let _ = menu.append_items(&[&nav_menu, &features_menu, &subtitles_menu]);

    // Window Menu (macOS)
    #[cfg(target_os = "macos")]
    {
        let window_menu = Submenu::new("Window", true);
        let _ = window_menu.append_items(&[
            &PredefinedMenuItem::minimize(None),
            &PredefinedMenuItem::fullscreen(None),
            &PredefinedMenuItem::close_window(None),
        ]);
        let _ = menu.append(&window_menu);
    }

    AppMenus {
        menu,
        go_home,
        go_back,
        go_forward,
        reload,
        toggle_adblock,
        toggle_sponsorblock,
        toggle_hybrid_player,
        toggle_hide_shorts,
        toggle_ad_tracking,
        open_ad_log,
        clear_ad_log,
        clear_browser_cache,
        toggle_vietsub,
        toggle_orig_sub,
        toggle_sub_sidebar,
        open_sub_cache_dir,
        clear_sub_cache,
        unload_whisper,
    }
}
