package app.kennwort

import android.graphics.Bitmap
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.ByteArrayInputStream

/**
 * The app's page (`useHttpsScheme`), by the address as the WebView wrote it: whatever is not plainly
 * the app's page does not load.
 */
object OwnPage {
  private const val START = "https://tauri.localhost/"

  fun isOwn(address: String) = address.startsWith(START)
}

/**
 * Keeps the WebView on the app's own page, around the client Tauri sets. A navigation to any other
 * address is refused, and a page that comes another way (a redirect, a form) stays empty. Web
 * addresses open in the phone's browser instead: src-tauri/src/links.rs.
 *
 * Passes on every callback RustWebViewClient overrides (wry 0.57.4); look again when wry is updated.
 */
class OwnPageClient(private val tauri: WebViewClient) : WebViewClient() {
  override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
    !OwnPage.isOwn(request.url.toString()) || tauri.shouldOverrideUrlLoading(view, request)

  override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
    if (request.isForMainFrame && !OwnPage.isOwn(request.url.toString())) {
      val nothing = ByteArrayInputStream(ByteArray(0))
      return WebResourceResponse("text/plain", "utf-8", 403, "Refused", emptyMap(), nothing)
    }
    return tauri.shouldInterceptRequest(view, request)
  }

  override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) =
    tauri.onPageStarted(view, url, favicon)

  override fun onPageFinished(view: WebView, url: String) = tauri.onPageFinished(view, url)

  override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) =
    tauri.doUpdateVisitedHistory(view, url, isReload)

  override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) =
    tauri.onReceivedError(view, request, error)
}
