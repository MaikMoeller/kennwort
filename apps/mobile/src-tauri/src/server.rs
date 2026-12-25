//! Which requests may leave the app for the company's server (docs/plan.md, Decisions, "Server
//! of the app"). The web app inside the webview keeps `connect-src 'self'`; it hands each API call to
//! the `server_fetch` command (commands.rs), and only what passes here goes out, to the one origin
//! the user set up. The rules mirror packages/client (server-url.ts, server-fetch.ts): HTTPS only,
//! plain HTTP only on this machine, no user info, no other origin, and (in the native client) no
//! redirect. Pure functions, errors as values; the tests below pin each rule.

use url::Url;

/// Why a server address or a request was refused; the code goes to the webview as is
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
  InvalidServer,
  InsecureServer,
  NoServer,
  ServerAlreadySet,
  StorageFailed,
  NotTheServer,
  Method,
  Header,
  Body,
  TooLarge,
  Unreachable,
  Unsupported,
}

impl Refusal {
  pub fn code(self) -> &'static str {
    match self {
      Refusal::InvalidServer => "invalid-server",
      Refusal::InsecureServer => "insecure-server",
      Refusal::NoServer => "no-server",
      Refusal::ServerAlreadySet => "server-already-set",
      Refusal::StorageFailed => "storage-failed",
      Refusal::NotTheServer => "not-the-server",
      Refusal::Method => "method",
      Refusal::Header => "header",
      Refusal::Body => "body",
      Refusal::TooLarge => "too-large",
      Refusal::Unreachable => "unreachable",
      Refusal::Unsupported => "unsupported",
    }
  }
}

const LOCAL: [&str; 3] = ["localhost", "127.0.0.1", "[::1]"];
/// The server's own paths (apps/web/src/sw/server-paths.ts); nothing else is ever asked for
const PREFIXES: [&str; 2] = ["/api/", "/auth/"];
const METHODS: [&str; 4] = ["GET", "POST", "PUT", "DELETE"];
/// The headers the API client sets (packages/client/src/session/api.ts, packages/core sync/http.ts)
const HEADERS: [&str; 5] = [
  "accept",
  "authorization",
  "content-type",
  "x-kennwort-device",
  "x-kennwort-device-name",
];
/// Far above the largest JSON the API takes (an import of many entries), well below memory trouble
pub const MAX_BODY: usize = 32 * 1024 * 1024;

/// A sealed chunk of an attached file (docs/sicherheitsdesign.md, F-16): 1 MiB and what sealing adds
pub const MAX_CHUNK: usize = 1024 * 1024 + 41;
/// The same as base64url without padding, as it crosses the IPC
pub const MAX_CHUNK_TEXT: usize = (MAX_CHUNK * 4).div_ceil(3);

fn is_local(url: &Url) -> bool {
  url.host_str().is_some_and(|host| LOCAL.contains(&host))
}

/// The origin of a typed server address, as serverOrigin in packages/client does it
pub fn server_origin(typed: &str) -> Result<String, Refusal> {
  let url = Url::parse(typed.trim()).map_err(|_| Refusal::InvalidServer)?;
  if !url.username().is_empty() || url.password().is_some() || url.host_str().is_none() {
    return Err(Refusal::InvalidServer);
  }
  match url.scheme() {
    "https" => Ok(url.origin().ascii_serialization()),
    "http" if is_local(&url) => Ok(url.origin().ascii_serialization()),
    "http" => Err(Refusal::InsecureServer),
    _ => Err(Refusal::InvalidServer),
  }
}

fn is_server_path(path: &str) -> bool {
  PREFIXES.iter().any(|prefix| path.starts_with(prefix))
}

/// The full address of one API path on the stored origin, or why it may not be asked for
pub fn request_url(origin: &str, path: &str) -> Result<Url, Refusal> {
  // Only a path below /api or /auth: never "//host", a backslash, a fragment or a control
  // character that a parser might read as something other than a path on this origin
  let plain = path.starts_with('/')
    && !path.starts_with("//")
    && !path.contains(['\\', '#'])
    && !path.chars().any(char::is_control);
  if !plain || !is_server_path(path) {
    return Err(Refusal::NotTheServer);
  }
  let base = server_origin(origin)
    .ok()
    .filter(|normal| normal == origin)
    .and_then(|normal| Url::parse(&normal).ok())
    .ok_or(Refusal::NoServer)?;
  let url = base.join(path).map_err(|_| Refusal::NotTheServer)?;
  // After the parser normalised it ("/api/../x" is "/x"): still this origin, still a server path
  if url.origin() != base.origin() || !is_server_path(url.path()) {
    return Err(Refusal::NotTheServer);
  }
  Ok(url)
}

/// Bytes as the API writes them: base64url without padding (packages/core, sync/bytes.ts)
fn is_base64url(text: &str) -> bool {
  text.len() % 4 != 1
    && text.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// An ID: 16 bytes
fn is_id(text: &str) -> bool {
  text.len() == 22 && is_base64url(text)
}

fn is_index(text: &str) -> bool {
  (1..=5).contains(&text.len()) && text.bytes().all(|b| b.is_ascii_digit())
}

/// Whether the address is that of a chunk of an attached file (P-29), the only bytes that are no
/// text: a member uploads and reads them, whoever an entry is shared with only reads them
pub fn is_chunk(method: &str, url: &Url) -> bool {
  let parts: Vec<&str> = url.path().split('/').skip(1).collect();
  let route = match parts.as_slice() {
    ["api", "vaults", vault, "entries", entry, "attachments", file, "chunks", index] => {
      Some((["PUT", "GET"].contains(&method), [vault, entry, file], index))
    }
    ["api", "shared", vault, entry, "attachments", file, "chunks", index] => {
      Some((method == "GET", [vault, entry, file], index))
    }
    _ => None,
  };
  url.query().is_none()
    && route.is_some_and(|(fits, ids, index)| {
      fits && ids.into_iter().all(|id| is_id(id)) && is_index(index)
    })
}

/// A chunk on its way out or in, as base64url: nothing else, and no longer than one can be
pub fn check_chunk(text: &str) -> Result<(), Refusal> {
  if text.len() > MAX_CHUNK_TEXT {
    return Err(Refusal::TooLarge);
  }
  is_base64url(text).then_some(()).ok_or(Refusal::Body)
}

pub fn check_method(method: &str) -> Result<(), Refusal> {
  METHODS.contains(&method).then_some(()).ok_or(Refusal::Method)
}

/// Only the API's own headers, by lower-case name; no line break can smuggle in another one
pub fn check_headers(headers: &[(String, String)]) -> Result<(), Refusal> {
  let fine = |(name, value): &(String, String)| {
    HEADERS.contains(&name.as_str()) && !value.contains(['\r', '\n', '\0'])
  };
  headers.iter().all(fine).then_some(()).ok_or(Refusal::Header)
}

pub fn check_body(body: Option<&str>) -> Result<(), Refusal> {
  match body {
    Some(text) if text.len() > MAX_BODY => Err(Refusal::TooLarge),
    _ => Ok(()),
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  const SERVER: &str = "https://kennwort.weber-haustechnik.test";

  #[test]
  fn keeps_only_the_origin_of_an_https_address() {
    assert_eq!(
      server_origin(" https://kennwort.weber-haustechnik.test/app?x=1 "),
      Ok(SERVER.into())
    );
    assert_eq!(
      server_origin("https://Kennwort.Weber-Haustechnik.test:8443"),
      Ok(format!("{SERVER}:8443"))
    );
  }

  #[test]
  fn allows_plain_http_only_on_this_machine() {
    for local in ["http://localhost:18100", "http://127.0.0.1:18100", "http://[::1]:18100"] {
      assert_eq!(server_origin(local), Ok(local.into()));
    }
    for remote in ["http://kennwort.weber-haustechnik.test", "http://localhost.evil.test"] {
      assert_eq!(server_origin(remote), Err(Refusal::InsecureServer), "{remote}");
    }
  }

  #[test]
  fn refuses_other_schemes_user_info_and_nonsense() {
    for typed in [
      "kennwort.weber-haustechnik.test",
      "ftp://kennwort.weber-haustechnik.test",
      "javascript:alert(1)",
      "https://anna:geheim@kennwort.weber-haustechnik.test",
      "https://anna@kennwort.weber-haustechnik.test",
      "",
      "https://",
    ] {
      assert_eq!(server_origin(typed), Err(Refusal::InvalidServer), "{typed}");
    }
  }

  #[test]
  fn resolves_api_paths_on_the_stored_origin() {
    let url = request_url(SERVER, "/api/vaults/abc/records?since=3").unwrap();
    assert_eq!(url.as_str(), format!("{SERVER}/api/vaults/abc/records?since=3"));
    let url = request_url(SERVER, "/auth/login-key/challenge").unwrap();
    assert_eq!(url.as_str(), format!("{SERVER}/auth/login-key/challenge"));
  }

  #[test]
  fn refuses_every_path_that_could_leave_the_origin_or_the_api() {
    for path in [
      "https://evil.test/api/x",
      "//evil.test/api/x",
      "/\\evil.test/api/x",
      "/api\\..\\..\\x",
      "api/x",
      "@evil.test/api/",
      "/api/../admin",
      "/api/%2e%2e/admin",
      "/api/x#fragment",
      "/api/x\n",
      "/api/\t/x",
      "/",
      "/index.html",
      "/apix",
      "/api",
    ] {
      assert_eq!(request_url(SERVER, path), Err(Refusal::NotTheServer), "{path}");
    }
  }

  #[test]
  fn needs_a_stored_origin_that_is_one() {
    for origin in ["", "https://kennwort.weber-haustechnik.test/x", "http://evil.test"] {
      assert_eq!(request_url(origin, "/api/vaults"), Err(Refusal::NoServer), "{origin}");
    }
  }

  #[test]
  fn allows_only_the_api_methods() {
    for method in METHODS {
      assert_eq!(check_method(method), Ok(()));
    }
    for method in ["CONNECT", "TRACE", "OPTIONS", "get", "PATCH", "POST\r\nX: y"] {
      assert_eq!(check_method(method), Err(Refusal::Method), "{method}");
    }
  }

  #[test]
  fn allows_only_the_api_headers_without_line_breaks() {
    let header = |name: &str, value: &str| vec![(name.to_string(), value.to_string())];
    assert_eq!(check_headers(&header("authorization", "Bearer abc")), Ok(()));
    assert_eq!(check_headers(&header("x-kennwort-device-name", "Pixel%208")), Ok(()));
    for (name, value) in [
      ("cookie", "a=b"),
      ("host", "evil.test"),
      ("Authorization", "Bearer abc"),
      ("authorization", "Bearer abc\r\nhost: evil.test"),
    ] {
      assert_eq!(check_headers(&header(name, value)), Err(Refusal::Header), "{name}");
    }
  }

  #[test]
  fn knows_the_chunks_of_attached_files_and_nothing_else() {
    let id = "AAAAAAAAAAAAAAAAAAAAA-";
    let vault = format!("/api/vaults/{id}/entries/{id}/attachments/{id}/chunks");
    let shared = format!("/api/shared/{id}/{id}/attachments/{id}/chunks");
    let chunk = |method: &str, path: &str| is_chunk(method, &request_url(SERVER, path).unwrap());
    for (method, path) in [("PUT", &vault), ("GET", &vault), ("GET", &shared)] {
      assert!(chunk(method, &format!("{path}/0")), "{method} {path}");
      assert!(chunk(method, &format!("{path}/26")), "{method} {path}");
    }
    for (method, path) in [
      ("PUT", format!("{shared}/0")),
      ("POST", format!("{vault}/0")),
      ("DELETE", format!("{vault}/0")),
      ("GET", vault.clone()),
      ("GET", format!("{vault}/")),
      ("GET", format!("{vault}/x")),
      ("GET", format!("{vault}/-1")),
      ("GET", format!("{vault}/123456")),
      ("GET", format!("{vault}/0/0")),
      ("GET", format!("{vault}/0?x=1")),
      ("GET", format!("{vault}/%30")),
      ("GET", vault.replace(id, "kurz") + "/0"),
      ("PUT", format!("/api/vaults/{id}/records")),
      ("GET", format!("/auth/vaults/{id}/entries/{id}/attachments/{id}/chunks/0")),
    ] {
      assert!(!chunk(method, &path), "{method} {path}");
    }
  }

  #[test]
  fn takes_a_chunk_only_as_base64url_and_no_longer_than_one_can_be() {
    for text in ["", "AAAA", "-_-_", "AAA", "AA"] {
      assert_eq!(check_chunk(text), Ok(()), "{text}");
    }
    for text in ["A", "AAAAA", "AA==", "AA+A", "AA/A", "AA A", "AAA\n", "{\"a\"}", "ääää"] {
      assert_eq!(check_chunk(text), Err(Refusal::Body), "{text}");
    }
    assert_eq!(check_chunk(&"A".repeat(MAX_CHUNK_TEXT)), Ok(()));
    assert_eq!(check_chunk(&"A".repeat(MAX_CHUNK_TEXT + 1)), Err(Refusal::TooLarge));
  }

  #[test]
  fn caps_the_body() {
    assert_eq!(check_body(None), Ok(()));
    assert_eq!(check_body(Some("{}")), Ok(()));
    assert_eq!(check_body(Some(&"a".repeat(MAX_BODY + 1))), Err(Refusal::TooLarge));
  }
}
