package app.kennwort

import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt

/**
 * #277: what Android's answers mean in the words of the bridge (apps/web/src/mobile/
 * biometric-native.ts), apart from the Keystore and the dialog so the JVM tests reach it.
 */
object BiometricRules {
  /** One key per account: turning off or renewing one never touches another's */
  fun alias(account: String) = "kennwort-biometric/$account"

  /** BiometricManager.canAuthenticate for the strong class alone */
  fun usable(answer: Int): String =
    when (answer) {
      BiometricManager.BIOMETRIC_SUCCESS -> "ready"
      BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "none"
      BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE -> "busy"
      else -> "unsupported"
    }

  /** BiometricPrompt.AuthenticationCallback.onAuthenticationError */
  fun promptError(code: Int): String =
    when (code) {
      BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT,
      BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT_PERMANENT -> "locked-out"
      BiometricPrompt.BIOMETRIC_ERROR_CANCELED,
      BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED,
      BiometricPrompt.BIOMETRIC_ERROR_TIMEOUT -> "cancelled"
      else -> "failed"
    }
}
