//! Links. The webview shows the app's own page only; the website of an entry opens in the phone's
//! browser, which has its address bar and its own data. The web app hands such a link to the command
//! `open_link` (apps/web/src/mobile/open-links.ts), and on Android the Kotlin plugin `LinksPlugin`
//! passes it on. Elsewhere (iOS for now) it does not open yet.
//! On Android OwnPageClient.kt keeps the webview on its page. iOS has only the rule here, for the
//! addresses Tauri passes to it; that app was never built yet and needs its own check first.

use url::Url;

#[derive(Debug, PartialEq)]
enum Target {
  App,
  Browser,
  Nowhere,
}

/// The app's page is https on Android (`useHttpsScheme`), Tauri's own scheme on iOS. Only web
/// addresses go to the browser: another scheme could start any app on the phone
fn target(url: &Url) -> Target {
  match url.scheme() {
    "https" if url.host_str() == Some("tauri.localhost") && url.port().is_none() => Target::App,
    "tauri" if url.host_str() == Some("localhost") => Target::App,
    "https" | "http" => Target::Browser,
    _ => Target::Nowhere,
  }
}

#[cfg(feature = "shell")]
pub mod shell {
  use tauri::{
    AppHandle, Runtime,
    plugin::{Builder, TauriPlugin},
  };
  use url::Url;

  use super::{Target, target};

  #[cfg(target_os = "android")]
  use tauri::Manager;

  #[cfg(target_os = "android")]
  struct NativeLinks<R: Runtime>(tauri::plugin::PluginHandle<R>);

  /// Registers the rule and the Android plugin (a class in the app module, gen/android)
  pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("kennwort-links")
      .setup(|_app, _api| {
        #[cfg(target_os = "android")]
        {
          let handle = _api.register_android_plugin("app.kennwort", "LinksPlugin")?;
          _app.manage(NativeLinks(handle));
        }
        Ok(())
      })
      .on_navigation(|_, url| target(url) == Target::App)
      .build()
  }

  /// The address is not logged, nor is a failure, which could name it
  #[tauri::command]
  pub fn open_link<R: Runtime>(app: AppHandle<R>, url: String) -> Result<(), String> {
    match Url::parse(&url) {
      Ok(url) if target(&url) == Target::Browser => open(&app, &url),
      _ => Err("not a web address".into()),
    }
  }

  #[cfg(target_os = "android")]
  fn open<R: Runtime>(app: &AppHandle<R>, url: &Url) -> Result<(), String> {
    let links = app.state::<NativeLinks<R>>();
    links
      .0
      .run_mobile_plugin::<serde_json::Value>("open", serde_json::json!({ "url": url.as_str() }))
      .map(|_| ())
      .map_err(|_| "open failed".into())
  }

  #[cfg(not(target_os = "android"))]
  fn open<R: Runtime>(_app: &AppHandle<R>, _url: &Url) -> Result<(), String> {
    Err("no browser on this platform yet".into())
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn target_of(text: &str) -> Target {
    target(&Url::parse(text).unwrap())
  }

  #[test]
  fn the_apps_own_page_stays_in_the_webview() {
    for own in [
      "https://tauri.localhost/",
      "https://tauri.localhost:443/entries/a?b#c",
      "tauri://localhost/",
    ] {
      assert_eq!(target_of(own), Target::App, "{own}");
    }
  }

  #[test]
  fn every_other_web_address_opens_in_the_browser() {
    for web in [
      "https://shop.example/login",
      "http://192.168.1.1/",
      "http://tauri.localhost/",
      "https://tauri.localhost:8443/",
      "https://tauri.localhost.example/",
      "https://tauri.localhost@shop.example/",
      "https://a.tauri.localhost/",
    ] {
      assert_eq!(target_of(web), Target::Browser, "{web}");
    }
  }

  #[test]
  fn other_schemes_open_nothing() {
    for other in [
      "about:blank",
      "blob:https://tauri.localhost/x",
      "content://app/x",
      "data:text/html,x",
      "file:///sdcard/x",
      "intent://x#Intent;scheme=https;end",
      "javascript:alert(1)",
      "market://details?id=x",
      "tauri://shop.example/",
    ] {
      assert_eq!(target_of(other), Target::Nowhere, "{other}");
    }
  }
}
