#[cfg(target_os = "macos")]
use block2::RcBlock;
#[cfg(target_os = "macos")]
use objc2::rc::Retained;
#[cfg(target_os = "macos")]
use objc2_foundation::{NSError, NSString};
#[cfg(target_os = "macos")]
use objc2_web_kit::{WKContentRuleList, WKContentRuleListStore, WKWebView};

#[allow(dead_code)]
pub const CONTENT_RULES_JSON: &str = include_str!("../assets/content_rules.json");
pub const ADBLOCK_SCRIPT: &str = include_str!("../assets/scripts/adblock_inject.js");
pub const SPONSORBLOCK_SCRIPT: &str = include_str!("../assets/scripts/sponsorblock.js");
pub const HYBRID_PLAYER_SCRIPT: &str = include_str!("../assets/scripts/hybrid_player.js");
pub const VIETSUB_SCRIPT: &str = include_str!("../assets/scripts/vietsub.js");

/// Compile and attach Apple's native WKContentRuleList to the given WKWebView,
/// and enable native macOS video features (Fullscreen, Picture-in-Picture).
#[cfg(target_os = "macos")]
pub fn attach_macos_webkit_features(webview: &WKWebView, enable_adblock: bool) {
    unsafe {
        let config = webview.configuration();
        let prefs = config.preferences();
        prefs.setElementFullscreenEnabled(true);

        let user_content_controller = config.userContentController();
        if !enable_adblock {
            user_content_controller.removeAllContentRuleLists();
            return;
        }

        if let Some(store) = WKContentRuleListStore::defaultStore() {
            let identifier = NSString::from_str("tubenoad-adblock-rules");
            let rules_str = NSString::from_str(CONTENT_RULES_JSON);

            let controller_retained = user_content_controller;
            let block = RcBlock::new(move |rule_list: *mut WKContentRuleList, err: *mut NSError| {
                if !err.is_null() {
                    let ns_err = &*err;
                    eprintln!("[blocker] Failed to compile WKContentRuleList: {:?}", ns_err);
                    return;
                }
                if !rule_list.is_null() {
                    if let Some(list) = Retained::retain(rule_list) {
                        controller_retained.addContentRuleList(&list);
                    }
                }
            });

            store.compileContentRuleListForIdentifier_encodedContentRuleList_completionHandler(
                Some(&identifier),
                Some(&rules_str),
                Some(&block),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn content_rules_json_is_valid_webkit_schema() {
        let parsed: serde_json::Value =
            serde_json::from_str(CONTENT_RULES_JSON).expect("content_rules.json must be valid JSON");
        let rules = parsed.as_array().expect("content_rules.json root must be an array");
        assert!(!rules.is_empty(), "content_rules.json must not be empty");

        for rule in rules {
            assert!(
                rule.get("trigger")
                    .and_then(|t| t.get("url-filter"))
                    .and_then(|v| v.as_str())
                    .is_some(),
                "every rule must have trigger.url-filter"
            );
            assert!(
                rule.get("action")
                    .and_then(|a| a.get("type"))
                    .and_then(|v| v.as_str())
                    .is_some(),
                "every rule must have action.type"
            );
        }
    }

    #[test]
    fn injected_scripts_are_non_empty() {
        assert!(ADBLOCK_SCRIPT.contains("ytInitialPlayerResponse"));
        assert!(SPONSORBLOCK_SCRIPT.contains("sponsorblock_fetch"));
    }
}

