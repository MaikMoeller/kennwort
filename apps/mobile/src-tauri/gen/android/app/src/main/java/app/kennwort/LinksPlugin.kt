package app.kennwort

import android.app.Activity
import android.content.Intent
import android.net.Uri
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin

@InvokeArg
class OpenArgs {
  lateinit var url: String
}

/**
 * Opens a web address in the phone's browser. Only the Rust side calls it (src-tauri/src/links.rs),
 * after it checked that the address is http or https; the plugin has no permission in the
 * capabilities, so the webview cannot reach it directly.
 */
@TauriPlugin
class LinksPlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun open(invoke: Invoke) {
    try {
      val uri = Uri.parse(invoke.parseArgs(OpenArgs::class.java).url)
      val view = Intent(Intent.ACTION_VIEW, uri)
        .addCategory(Intent.CATEGORY_BROWSABLE)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      activity.startActivity(view)
      invoke.resolve()
    } catch (e: Exception) {
      // No browser on the phone, for example; the exception's text could name the address
      invoke.reject("open failed")
    }
  }
}
