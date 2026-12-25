//! #277: the webview's four commands for unlocking with fingerprint or face on Android
//! (docs/sicherheitsdesign.md P-30, apps/web/src/mobile/biometric.ts, which holds every rule). They
//! pass the request on to BiometricPlugin.kt, which owns the Keystore key, and its answer back. The
//! account names the key, so its form is checked here. Nothing is logged or kept: one direction of
//! each carries the key of the account.

use serde::{Deserialize, Serialize};

/// Far above the box of F-17, whose longest part is the session token
const MAX_BYTES_TEXT: usize = 4096;
const MAX_PROMPT: usize = 200;

/// An account ID: 16 bytes as base64url
pub fn checked_account(account: String) -> Option<String> {
  (account.len() == 22 && account.bytes().all(is_base64url)).then_some(account)
}

fn is_base64url(byte: u8) -> bool {
  byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_'
}

/// What is sealed or opened; no Debug, so it cannot end up in a message
#[derive(Deserialize, Serialize)]
pub struct Request {
  account: String,
  aad: String,
  data: String,
  title: String,
  cancel: String,
}

pub fn checked_request(request: Request) -> Option<Request> {
  let bytes = |text: &str| !text.is_empty() && text.len() <= MAX_BYTES_TEXT && text.bytes().all(is_base64url);
  let words = |text: &str| !text.is_empty() && text.len() <= MAX_PROMPT;
  checked_account(request.account.clone())?;
  (bytes(&request.aad) && bytes(&request.data) && words(&request.title) && words(&request.cancel)).then_some(request)
}

#[cfg(feature = "shell")]
pub use shell::*;

#[cfg(feature = "shell")]
mod shell {
  use serde::{Deserialize, Serialize, de::DeserializeOwned};
  use tauri::{
    AppHandle, Runtime,
    plugin::{Builder, TauriPlugin},
  };

  use super::{Request, checked_account, checked_request};

  #[cfg(target_os = "android")]
  struct NativeBiometric<R: Runtime>(tauri::plugin::PluginHandle<R>);

  /// Registers the Kotlin plugin; iOS has none (#277)
  pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("kennwort-biometric")
      .setup(|_app, _api| {
        #[cfg(target_os = "android")]
        {
          use tauri::Manager;
          let handle = _api.register_android_plugin("app.kennwort", "BiometricPlugin")?;
          _app.manage(NativeBiometric(handle));
        }
        Ok(())
      })
      .build()
  }

  #[derive(Deserialize, Serialize)]
  pub struct Status {
    usable: String,
    key: String,
    boot: i64,
    elapsed: i64,
  }

  /// The bytes, or why there are none
  #[derive(Deserialize, Serialize)]
  pub struct Answer {
    data: Option<String>,
    error: Option<String>,
  }

  #[derive(Serialize)]
  struct Account {
    account: String,
  }

  #[derive(Deserialize)]
  struct Done {}

  // Not the blocking call: Android's dialog waits for a person
  #[cfg(target_os = "android")]
  async fn call<R: Runtime, T: DeserializeOwned>(
    app: &AppHandle<R>,
    command: &str,
    args: impl Serialize,
  ) -> Result<T, &'static str> {
    use tauri::Manager;
    let native = app.try_state::<NativeBiometric<R>>().ok_or("unsupported")?;
    native
      .0
      .run_mobile_plugin_async::<T>(command, args)
      .await
      .map_err(|_| "biometric failed")
  }

  #[cfg(not(target_os = "android"))]
  async fn call<R: Runtime, T: DeserializeOwned>(
    _app: &AppHandle<R>,
    _command: &str,
    _args: impl Serialize,
  ) -> Result<T, &'static str> {
    Err("unsupported")
  }

  /// Sensor, the account's key, boot counter and time since boot
  #[tauri::command]
  pub async fn biometric_status<R: Runtime>(app: AppHandle<R>, account: String) -> Result<Status, &'static str> {
    let account = checked_account(account).ok_or("invalid account")?;
    call(&app, "status", Account { account }).await
  }

  /// A new key for the account, used once to seal after the biometric check
  #[tauri::command]
  pub async fn biometric_seal<R: Runtime>(app: AppHandle<R>, request: Request) -> Result<Answer, &'static str> {
    let request = checked_request(request).ok_or("invalid request")?;
    call(&app, "seal", request).await
  }

  /// Opens with the account's key after the biometric check
  #[tauri::command]
  pub async fn biometric_open<R: Runtime>(app: AppHandle<R>, request: Request) -> Result<Answer, &'static str> {
    let request = checked_request(request).ok_or("invalid request")?;
    call(&app, "open", request).await
  }

  /// Deletes the account's key
  #[tauri::command]
  pub async fn biometric_drop<R: Runtime>(app: AppHandle<R>, account: String) -> Result<(), &'static str> {
    let account = checked_account(account).ok_or("invalid account")?;
    call::<R, Done>(&app, "drop", Account { account }).await.map(|_| ())
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  const ACCOUNT: &str = "AAAAAAAAAAAAAAAAAAAA-_";

  fn request(change: impl FnOnce(&mut Request)) -> bool {
    let mut request = Request {
      account: ACCOUNT.into(),
      aad: "AQI".into(),
      data: "AwQF".into(),
      title: "Kennwort entsperren".into(),
      cancel: "Passphrase verwenden".into(),
    };
    change(&mut request);
    checked_request(request).is_some()
  }

  #[test]
  fn names_a_key_only_after_an_account_id() {
    assert_eq!(checked_account(ACCOUNT.into()), Some(ACCOUNT.into()));
    for wrong in ["", "AAAA", "AAAAAAAAAAAAAAAAAAAA/+", "AAAAAAAAAAAAAAAAAAAAAAA", "AAAAAAAAAAAAAAAAAAAAä"] {
      assert_eq!(checked_account(wrong.into()), None, "{wrong}");
    }
  }

  #[test]
  fn passes_on_only_a_well_formed_request() {
    assert!(request(|_| {}));
    assert!(!request(|r| r.account = "../other".into()));
    assert!(!request(|r| r.aad = String::new()));
    assert!(!request(|r| r.data = "not base64url!".into()));
    assert!(request(|r| r.data = "A".repeat(MAX_BYTES_TEXT)));
    assert!(!request(|r| r.data = "A".repeat(MAX_BYTES_TEXT + 1)));
    assert!(!request(|r| r.title = "a".repeat(MAX_PROMPT + 1)));
    assert!(!request(|r| r.cancel = String::new()));
  }
}
