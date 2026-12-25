package app.kennwort

import android.content.Context
import android.content.pm.PackageManager
import android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import androidx.annotation.RequiresApi
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.UnrecoverableKeyException
import java.util.concurrent.Executor
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** The words of Android's dialog, from the webview's language */
class PromptText(val title: String, val cancel: String)

/** The bytes, or the bridge's word for why there are none */
class BoxAnswer(val data: ByteArray?, val error: String?)

/**
 * #277 (docs/sicherheitsdesign.md P-30): an AES-256-GCM key per account in the Android Keystore that
 * works only through BiometricPrompt's CryptoObject: every use needs its own strong biometric check, no
 * device PIN instead, and a newly enrolled finger or face destroys it. Not through a yes of the dialog:
 * without the check the Keystore does not finish the operation. The app passes its activity as the context.
 */
@RequiresApi(Build.VERSION_CODES.R)
class BiometricBox(private val context: Context, private val background: Executor) {
  private val keyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }

  /**
   * "valid", "invalidated" or "missing". Any other failure of the Keystore throws: it says nothing
   * about the key, and must not turn anything off
   */
  fun keyState(account: String): String {
    val alias = BiometricRules.alias(account)
    if (!keyStore.containsAlias(alias)) return "missing"
    return try {
      val key = keyStore.getKey(alias, null) as? SecretKey ?: return "missing"
      Cipher.getInstance(TRANSFORMATION).init(Cipher.ENCRYPT_MODE, key)
      "valid"
    } catch (_: KeyPermanentlyInvalidatedException) {
      "invalidated"
    } catch (_: UnrecoverableKeyException) {
      "invalidated"
    }
  }

  fun drop(account: String) = keyStore.deleteEntry(BiometricRules.alias(account))

  /**
   * Always with a new key, in place of the account's old one. The Keystore also fails with unchecked
   * exceptions (ProviderException): whatever happens, `plain` is overwritten and an answer comes
   */
  fun seal(account: String, aad: ByteArray, plain: ByteArray, text: PromptText, done: (BoxAnswer) -> Unit) {
    val cipher =
      try {
        Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, newKey(account)) }
      } catch (_: Exception) {
        plain.fill(0)
        return done(BoxAnswer(null, "failed"))
      }
    prompt(cipher, text, { plain.fill(0); done(it) }) {
      it.updateAAD(aad)
      it.iv + it.doFinal(plain)
    }
  }

  fun open(account: String, aad: ByteArray, sealed: ByteArray, text: PromptText, done: (BoxAnswer) -> Unit) {
    if (sealed.size <= IV_BYTES + TAG_BITS / 8) return done(BoxAnswer(null, "failed"))
    val cipher =
      try {
        val key = keyStore.getKey(BiometricRules.alias(account), null) as? SecretKey
        val iv = GCMParameterSpec(TAG_BITS, sealed, 0, IV_BYTES)
        Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.DECRYPT_MODE, key ?: throw UnrecoverableKeyException(), iv) }
      } catch (_: KeyPermanentlyInvalidatedException) {
        return done(BoxAnswer(null, "invalidated"))
      } catch (_: UnrecoverableKeyException) {
        return done(BoxAnswer(null, "invalidated"))
      } catch (_: GeneralSecurityException) {
        return done(BoxAnswer(null, "failed"))
      }
    prompt(cipher, text, done) {
      it.updateAAD(aad)
      it.doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES)
    }
  }

  private fun newKey(account: String): SecretKey {
    val alias = BiometricRules.alias(account)
    drop(account)
    val strongBox = context.packageManager.hasSystemFeature(PackageManager.FEATURE_STRONGBOX_KEYSTORE)
    if (!strongBox) return generate(alias, false)
    return try {
      generate(alias, true)
    } catch (_: StrongBoxUnavailableException) {
      generate(alias, false)
    }
  }

  private fun generate(alias: String, strongBox: Boolean): SecretKey {
    val spec =
      KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .setUserAuthenticationRequired(true)
        // 0 seconds: every use needs its own check
        .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
        .setInvalidatedByBiometricEnrollment(true)
        .setIsStrongBoxBacked(strongBox)
        .build()
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE).run {
      init(spec)
      generateKey()
    }
  }

  /** Android's dialog on the cipher; `work` runs only with the cipher the check released */
  private fun prompt(cipher: Cipher, text: PromptText, done: (BoxAnswer) -> Unit, work: (Cipher) -> ByteArray) {
    val callback =
      object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
          val released = result.cryptoObject?.cipher
          val bytes =
            try {
              released?.let(work)
            } catch (_: Exception) {
              null
            }
          done(BoxAnswer(bytes, if (bytes == null) "failed" else null))
        }

        // A finger that does not fit is no end: the dialog stays and counts
        override fun onAuthenticationError(code: Int, message: CharSequence?) {
          done(BoxAnswer(null, BiometricRules.promptError(code)))
        }
      }
    context.mainExecutor.execute {
      BiometricPrompt.Builder(context)
        .setTitle(text.title)
        .setAllowedAuthenticators(BIOMETRIC_STRONG)
        .setNegativeButton(text.cancel, background) { _, _ -> done(BoxAnswer(null, "cancelled")) }
        .build()
        .authenticate(BiometricPrompt.CryptoObject(cipher), CancellationSignal(), background, callback)
    }
  }

  private companion object {
    const val KEYSTORE = "AndroidKeyStore"
    const val TRANSFORMATION = "AES/GCM/NoPadding"
    const val IV_BYTES = 12
    const val TAG_BITS = 128
  }
}
