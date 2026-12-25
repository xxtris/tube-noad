use crate::config::AppConfig;
use muda::accelerator::{Accelerator, Code, Modifiers};
use muda::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};

pub struct AppMenus {
    pub menu: Menu,
    pub go_home: MenuItem,
    pub go_back: MenuItem,
    pub go_forward: MenuItem,
    pub reload: MenuItem,
    pub toggle_adblock: CheckMenuItem,
    pub toggle_sponsorblock: CheckMenuItem,
    pub toggle_hide_shorts: CheckMenuItem,
}

pub fn build_menu_bar(config: &AppConfig) -> AppMenus {
    let menu = Menu::new();

    // App Menu (macOS standard first submenu)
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

    // Edit Menu (required on macOS for Cmd+C / Cmd+V / Cmd+A inside WebView inputs)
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

    // Navigate / View Menu
    let nav_menu = Submenu::new("Navigate", true);
    let go_home = MenuItem::new(
        "Home",
        true,
        Some(Accelerator::new(Some(Modifiers::META | Modifiers::SHIFT), Code::KeyH)),
    );
    let go_back = MenuItem::new(
        "Back",
        true,
        Some(Accelerator::new(Some(Modifiers::META), Code::BracketLeft)),
    );
    let go_forward = MenuItem::new(
        "Forward",
        true,
        Some(Accelerator::new(Some(Modifiers::META), Code::BracketRight)),
    );
    let reload = MenuItem::new(
        "Reload",
        true,
        Some(Accelerator::new(Some(Modifiers::META), Code::KeyR)),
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
    let toggle_adblock = CheckMenuItem::new("Chặn quảng cáo YouTube", true, config.adblock_enabled, None);
    let toggle_sponsorblock = CheckMenuItem::new(
        "Tự động bỏ qua tài trợ (SponsorBlock)",
        true,
        config.sponsorblock_enabled,
        None,
    );
    let toggle_hide_shorts = CheckMenuItem::new("Ẩn mục Shorts", true, config.hide_shorts, None);
    let _ = features_menu.append_items(&[
        &toggle_adblock,
        &toggle_sponsorblock,
        &PredefinedMenuItem::separator(),
        &toggle_hide_shorts,
    ]);

    // Window Menu
    let window_menu = Submenu::new("Window", true);
    let _ = window_menu.append_items(&[
        &PredefinedMenuItem::minimize(None),
        &PredefinedMenuItem::fullscreen(None),
        &PredefinedMenuItem::close_window(None),
    ]);

    let _ = menu.append_items(&[&app_menu, &edit_menu, &nav_menu, &features_menu, &window_menu]);

    AppMenus {
        menu,
        go_home,
        go_back,
        go_forward,
        reload,
        toggle_adblock,
        toggle_sponsorblock,
        toggle_hide_shorts,
    }
}
