//! What crosses between the webview, the stored origin and the platform's HTTP client (docs/plan.md,
//! Decisions, "Server of the app"): the webview names only a path, the address is built here on
//! the one stored origin (server.rs), and only a final answer goes back. Pure apart from the origin
//! file; the Tauri commands that use it are in commands.rs.

use std::{fs, path::Path};

use serde::{Deserialize, Serialize};

use crate::server::{
  MAX_BODY, Refusal, check_body, check_chunk, check_headers, check_method, is_chunk, request_url,
  server_origin,
};

/// The file in the app's own data directory that holds the origin, nothing else
const ORIGIN_FILE: &str = "server-origin";

/// One API call as the webview hands it over (apps/web/src/mobile/native-send.ts)
#[derive(Debug, Deserialize)]
pub struct ApiRequest {
  pub method: String,
  pub path: String,
  pub headers: Vec<(String, String)>,
  pub body: Option<String>,
  /// In place of a body: a sealed chunk of an attached file as base64url (#195), only to its address
  #[serde(default)]
  pub chunk: Option<String>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct NativeHeader {
  pub name: String,
  pub value: String,
}

/// What the platform's client sends: the full address on the stored origin, checked
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct NativeRequest {
  pub url: String,
  pub method: String,
  pub headers: Vec<NativeHeader>,
  pub body: Option<String>,
  pub chunk: Option<String>,
  /// The address is a chunk's: a good answer comes back as base64url, not read as text
  pub binary: bool,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiResponse {
  pub status: u16,
  pub content_type: Option<String>,
  pub body: String,
  /// The body is a chunk as base64url; only where one was asked for
  #[serde(default)]
  pub binary: bool,
}

/// The stored origin, if the file holds exactly one valid origin
pub fn read_origin(dir: &Path) -> Option<String> {
  let text = fs::read_to_string(dir.join(ORIGIN_FILE)).ok()?;
  server_origin(&text).ok().filter(|origin| *origin == text)
}

/// Stores the origin of a typed address once; another server means clearing the app's data
pub fn store_origin(dir: &Path, typed: &str) -> Result<String, Refusal> {
  if read_origin(dir).is_some() {
    return Err(Refusal::ServerAlreadySet);
  }
  let origin = server_origin(typed)?;
  fs::create_dir_all(dir)
    .and_then(|()| fs::write(dir.join(ORIGIN_FILE), &origin))
    .map_err(|_| Refusal::StorageFailed)?;
  Ok(origin)
}

/// The checked request for the platform's client, or why it may not go out
pub fn native_request(origin: Option<&str>, request: ApiRequest) -> Result<NativeRequest, Refusal> {
  let origin = origin.ok_or(Refusal::NoServer)?;
  let url = request_url(origin, &request.path)?;
  check_method(&request.method)?;
  check_headers(&request.headers)?;
  check_body(request.body.as_deref())?;
  let to_chunk = is_chunk(&request.method, &url);
  if let Some(chunk) = &request.chunk {
    // Bytes go to a chunk's address and nowhere else, and never beside a text
    if !to_chunk || request.method != "PUT" || request.body.is_some() {
      return Err(Refusal::Body);
    }
    check_chunk(chunk)?;
  }
  let binary = to_chunk && request.method == "GET";
  Ok(NativeRequest {
    url: url.into(),
    method: request.method,
    headers: request
      .headers
      .into_iter()
      .map(|(name, value)| NativeHeader { name, value })
      .collect(),
    body: request.body,
    chunk: request.chunk,
    binary,
  })
}

/// An answer the webview may see: a final status, never a redirect the client should have refused,
/// and no larger than the platform client's cap (ServerPlugin.kt), in case a client lacks one.
/// `binary`: a chunk was asked for (NativeRequest), and only then may bytes come back
pub fn checked_response(response: ApiResponse, binary: bool) -> Result<ApiResponse, Refusal> {
  if response.body.len() > MAX_BODY {
    return Err(Refusal::TooLarge);
  }
  if response.binary {
    if !binary {
      return Err(Refusal::Body);
    }
    check_chunk(&response.body)?;
  }
  let fine = (200..=599).contains(&response.status) && !(300..=399).contains(&response.status);
  fine.then_some(response).ok_or(Refusal::Unreachable)
}

#[cfg(test)]
mod tests {
  use super::*;

  const SERVER: &str = "https://kennwort.weber-haustechnik.test";

  fn scratch(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("kennwort-mobile-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    dir
  }

  fn request(path: &str) -> ApiRequest {
    ApiRequest {
      method: "PUT".into(),
      path: path.into(),
      headers: vec![("authorization".into(), "Bearer abc".into())],
      body: Some("{}".into()),
      chunk: None,
    }
  }

  const ID: &str = "AAAAAAAAAAAAAAAAAAAAAA";

  /// A chunk of an attached file on its way to the server
  fn chunk(text: &str) -> ApiRequest {
    ApiRequest {
      body: None,
      chunk: Some(text.into()),
      ..request(&format!("/api/vaults/{ID}/entries/{ID}/attachments/{ID}/chunks/0"))
    }
  }

  #[test]
  fn stores_the_origin_once() {
    let dir = scratch("once");
    assert_eq!(read_origin(&dir), None);
    assert_eq!(store_origin(&dir, "kennwort"), Err(Refusal::InvalidServer));
    assert_eq!(store_origin(&dir, &format!("{SERVER}/app")), Ok(SERVER.into()));
    assert_eq!(read_origin(&dir), Some(SERVER.into()));
    assert_eq!(store_origin(&dir, "https://evil.test"), Err(Refusal::ServerAlreadySet));
    assert_eq!(read_origin(&dir), Some(SERVER.into()));
    let _ = fs::remove_dir_all(&dir);
  }

  #[test]
  fn reads_nothing_but_an_exact_origin_from_the_file() {
    let dir = scratch("exact");
    fs::create_dir_all(&dir).unwrap();
    for text in [format!("{SERVER}/api"), format!("{SERVER}\n"), "http://evil.test".into()] {
      fs::write(dir.join(ORIGIN_FILE), text.as_str()).unwrap();
      assert_eq!(read_origin(&dir), None, "{text}");
    }
    let _ = fs::remove_dir_all(&dir);
  }

  #[test]
  fn builds_the_request_on_the_stored_origin() {
    let native = native_request(Some(SERVER), request("/api/vaults/abc/records")).unwrap();
    assert_eq!(
      native,
      NativeRequest {
        url: format!("{SERVER}/api/vaults/abc/records"),
        method: "PUT".into(),
        headers: vec![NativeHeader { name: "authorization".into(), value: "Bearer abc".into() }],
        body: Some("{}".into()),
        chunk: None,
        binary: false,
      }
    );
  }

  #[test]
  fn sends_bytes_only_to_the_address_of_a_chunk() {
    let sent = native_request(Some(SERVER), chunk("AAEC")).unwrap();
    assert_eq!((sent.chunk.as_deref(), sent.body, sent.binary), (Some("AAEC"), None, false));
    let elsewhere = ApiRequest { path: "/api/vaults/abc/records".into(), ..chunk("AAEC") };
    assert_eq!(native_request(Some(SERVER), elsewhere), Err(Refusal::Body));
    let read = ApiRequest { method: "GET".into(), ..chunk("AAEC") };
    assert_eq!(native_request(Some(SERVER), read), Err(Refusal::Body));
    let both = ApiRequest { body: Some("{}".into()), ..chunk("AAEC") };
    assert_eq!(native_request(Some(SERVER), both), Err(Refusal::Body));
    assert_eq!(native_request(Some(SERVER), chunk("no bytes")), Err(Refusal::Body));
    let long = "A".repeat(crate::server::MAX_CHUNK_TEXT + 1);
    assert_eq!(native_request(Some(SERVER), chunk(&long)), Err(Refusal::TooLarge));
  }

  #[test]
  fn takes_bytes_back_only_where_a_chunk_was_asked_for() {
    let read = ApiRequest { method: "GET".into(), chunk: None, ..chunk("") };
    assert!(native_request(Some(SERVER), read).unwrap().binary);
    let bytes = |body: &str| ApiResponse {
      status: 200,
      content_type: None,
      body: body.into(),
      binary: true,
    };
    assert_eq!(checked_response(bytes("AAEC"), true).map(|r| r.body), Ok("AAEC".into()));
    assert_eq!(checked_response(bytes("AAEC"), false).map(|r| r.status), Err(Refusal::Body));
    assert_eq!(checked_response(bytes("no bytes"), true).map(|r| r.status), Err(Refusal::Body));
    // A refusal of the server stays the text it is
    let refused = ApiResponse { status: 404, binary: false, ..bytes("{}") };
    assert_eq!(checked_response(refused, true).map(|r| r.body), Ok("{}".into()));
  }

  #[test]
  fn sends_nothing_without_a_server_or_off_its_api() {
    assert_eq!(native_request(None, request("/api/vaults")), Err(Refusal::NoServer));
    assert_eq!(
      native_request(Some(SERVER), request("https://evil.test/api/vaults")),
      Err(Refusal::NotTheServer)
    );
    let cookie = ApiRequest { headers: vec![("cookie".into(), "a=b".into())], ..request("/api/x") };
    assert_eq!(native_request(Some(SERVER), cookie), Err(Refusal::Header));
    let trace = ApiRequest { method: "TRACE".into(), ..request("/api/x") };
    assert_eq!(native_request(Some(SERVER), trace), Err(Refusal::Method));
  }

  #[test]
  fn passes_on_final_answers_only() {
    let answer =
      |status| ApiResponse { status, content_type: None, body: String::new(), binary: false };
    assert_eq!(checked_response(answer(200), false).map(|r| r.status), Ok(200));
    assert_eq!(checked_response(answer(409), false).map(|r| r.status), Ok(409));
    for status in [0, 101, 301, 302, 307, 308, 600] {
      assert_eq!(checked_response(answer(status), false).map(|r| r.status), Err(Refusal::Unreachable));
    }
  }

  #[test]
  fn caps_the_answer_in_rust_too() {
    let big = ApiResponse {
      status: 200,
      content_type: None,
      body: "a".repeat(MAX_BODY + 1),
      binary: false,
    };
    assert_eq!(checked_response(big, false).map(|r| r.status), Err(Refusal::TooLarge));
  }
}
