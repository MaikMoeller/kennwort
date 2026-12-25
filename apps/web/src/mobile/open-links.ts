/**
 * Links to other sites in the mobile app: the webview shows the app's own page only, so a click on
 * one goes to the phone's browser through the Rust command `open_link` (apps/mobile/src-tauri/src/
 * links.rs), which takes http and https only. A link that cannot be opened does nothing.
 */
import type { Invoke } from "./native-send.ts";

export const openLinksOutside = (invoke: Invoke, page: Document = document) =>
  page.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest("a") : null;
    if (event.defaultPrevented || !link?.href || link.origin === location.origin) return;
    if (link.protocol !== "https:" && link.protocol !== "http:") return;
    event.preventDefault();
    void invoke("open_link", { url: link.href }).catch(() => undefined);
  });
