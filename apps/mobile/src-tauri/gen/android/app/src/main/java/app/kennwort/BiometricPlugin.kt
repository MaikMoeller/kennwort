package app.kennwort

import android.app.Activity
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.util.Base64
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.concurrent.Executors

@InvokeArg
class BiometricAccountArgs {
  lateinit var account: String
}

@InvokeArg
class BiometricRequestArgs {
  lateinit var account: String
  lateinit var aad: String
  lateinit var data: String
  lateinit var title: String
  lateinit var cancel: String
}

/**
 * #277: unlocking with fingerprint or face (Rust commands in src-tauri/src/biometric.rs). It only
 * reports and uses the Keystore key (BiometricBox); when it may be used is decided in the webview
 * (apps/web/src/mobile/biometric.ts). Below Android 11 there is nothing to turn on. Making a key in
 * StrongBox takes seconds, so nothing runs on the main thread, and one after the other.
 */
@TauriPlugin
class BiometricPlugin(private val activity: Activity) : Plugin(activity) {
  private val background = Executors.newSingleThreadExecutor()
  private val box by lazy {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) BiometricBox(activity, background) else null
  }

  /** Whatever fails unexpectedly is one fixed word: an exception's text stays here */
  private fun run(invoke: Invoke, work: (BiometricBox?) -> Unit) =
    background.execute {
      try {
        work(box)
      } catch (_: Exception) {
        invoke.reject("biometric failed")
      }
    }

  @Command
  fun status(invoke: Invoke) {
    val account = invoke.parseArgs(BiometricAccountArgs::class.java).account
    run(invoke) { box ->
      invoke.resolve(
        JSObject().apply {
          put("usable", usable())
          put("key", box?.keyState(account) ?: "missing")
          put("boot", Settings.Global.getInt(activity.contentResolver, Settings.Global.BOOT_COUNT))
          put("elapsed", SystemClock.elapsedRealtime())
        })
    }
  }

  private fun usable(): String {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return "unsupported"
    val manager = activity.getSystemService(BiometricManager::class.java) ?: return "unsupported"
    return BiometricRules.usable(manager.canAuthenticate(BIOMETRIC_STRONG))
  }

  @Command
  fun seal(invoke: Invoke) {
    val args = invoke.parseArgs(BiometricRequestArgs::class.java)
    run(invoke) { box ->
      if (box == null) invoke.reject("unsupported")
      else box.seal(args.account, decode(args.aad), decode(args.data), text(args)) { answer(invoke, it) }
    }
  }

  @Command
  fun open(invoke: Invoke) {
    val args = invoke.parseArgs(BiometricRequestArgs::class.java)
    run(invoke) { box ->
      if (box == null) invoke.reject("unsupported")
      else box.open(args.account, decode(args.aad), decode(args.data), text(args)) { answer(invoke, it) }
    }
  }

  @Command
  fun drop(invoke: Invoke) {
    val account = invoke.parseArgs(BiometricAccountArgs::class.java).account
    run(invoke) { box ->
      box?.drop(account)
      invoke.resolve(JSObject())
    }
  }

  private fun answer(invoke: Invoke, answer: BoxAnswer) {
    invoke.resolve(
      JSObject().apply {
        answer.data?.let { put("data", Base64.encodeToString(it, BASE64URL)) }
        answer.error?.let { put("error", it) }
      })
    answer.data?.fill(0)
  }

  private fun text(args: BiometricRequestArgs) = PromptText(args.title, args.cancel)

  private fun decode(text: String): ByteArray = Base64.decode(text, BASE64URL)

  private companion object {
    const val BASE64URL = Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP
  }
}
