package app.kennwort

import android.app.Activity
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith

/**
 * #277, emulator (nightly, android-emulator.yml): without an enrolled finger, as the emulator starts,
 * Android makes no key that works without one, and nothing is sealed. With a finger a person checks
 * it on a real phone (docs/handy.md).
 */
@RunWith(AndroidJUnit4::class)
class BiometricBoxTest {
  private val account = "AAAAAAAAAAAAAAAAAAAAAA"

  @Test
  fun sealsNothingWithoutAnEnrolledFinger() {
    ActivityScenario.launch(MainActivity::class.java).use { scenario ->
      val started = CompletableFuture<Activity>()
      scenario.onActivity { started.complete(it) }
      val activity = started.get(10, TimeUnit.SECONDS)
      val manager = activity.getSystemService(BiometricManager::class.java)
      assertEquals("none", BiometricRules.usable(manager.canAuthenticate(BIOMETRIC_STRONG)))
      val box = BiometricBox(activity, Executors.newSingleThreadExecutor())
      val answer = CompletableFuture<BoxAnswer>()
      box.seal(account, byteArrayOf(1), byteArrayOf(2), PromptText("Test", "Cancel")) { answer.complete(it) }
      assertNull(answer.get(30, TimeUnit.SECONDS).data)
      assertEquals("missing", box.keyState(account))
    }
  }
}
