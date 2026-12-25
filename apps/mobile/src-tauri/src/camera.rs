//! What the page may ask the phone for: the camera, for the QR scan, and nothing else (microphone,
//! location, ...). On Android the app's own page is the only one that can ask: the webview shows no
//! other (OwnPageClient.kt), and the CSP allows no frames. iOS has only the rule in links.rs; that
//! app was never built yet, and its camera needs its own check first.

use tauri::webview::{PermissionKind, PermissionResponse};

/// `Default` leaves the camera to the system's own question
pub fn permission(kind: PermissionKind) -> PermissionResponse {
  match kind {
    PermissionKind::Camera => PermissionResponse::Default,
    _ => PermissionResponse::Deny,
  }
}
