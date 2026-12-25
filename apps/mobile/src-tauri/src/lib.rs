//! The Rust side of Kennwort's mobile app stays thin (docs/plan.md, "Phone and mobile app"): it
//! opens one webview on the web app's bundled build and passes its API calls on to the one server
//! the user set up (commands.rs, bridge.rs, server.rs), so the CSP keeps `connect-src 'self'`.
//! Keys, unlocking and matching live in the TypeScript packages inside the webview; the native
//! autofill service of K-802 calls that same code through the bridge (autofill.rs,
//! packages/client/src/autofill).

// Without the shell only the tests use the rules (Cargo.toml, features)
#![cfg_attr(not(feature = "shell"), allow(dead_code))]

mod autofill;
mod biometric;
mod bridge;
#[cfg(feature = "shell")]
mod camera;
#[cfg(feature = "shell")]
mod clipboard;
#[cfg(feature = "shell")]
mod commands;
mod links;
mod live;
mod server;

#[cfg(feature = "shell")]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .runtime(tauri_runtime_wry::Wry::default())
    .plugin(commands::native_http())
    .plugin(clipboard::init())
    .plugin(autofill::init())
    .plugin(biometric::init())
    .plugin(links::shell::init())
    .on_permission_request(|_, kind| camera::permission(kind))
    .invoke_handler(tauri::generate_handler![
      autofill::autofill_pending,
      autofill::autofill_respond,
      autofill::autofill_take_save,
      biometric::biometric_drop,
      biometric::biometric_open,
      biometric::biometric_seal,
      biometric::biometric_status,
      clipboard::copy_secret,
      commands::server_get,
      commands::server_set,
      commands::server_fetch,
      commands::server_stream,
      commands::server_stream_close,
      links::shell::open_link
    ])
    .run(tauri::generate_context!())
    .expect("error while running Kennwort");
}
