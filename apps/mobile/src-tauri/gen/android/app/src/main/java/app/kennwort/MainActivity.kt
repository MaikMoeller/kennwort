package app.kennwort

import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // K-803: no screenshots or screen recordings of the vault, and a blank preview in recents
    window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  /** Wry sets its client right after this call, in the same turn of the main thread; ours goes around it */
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    Handler(Looper.getMainLooper()).post {
      webView.webViewClient = OwnPageClient(webView.webViewClient)
    }
  }
}
