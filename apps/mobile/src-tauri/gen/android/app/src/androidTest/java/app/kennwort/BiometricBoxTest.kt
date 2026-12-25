package app.kennwort

import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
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
 * it on a real phone (docs/handy.md). No activity: the runner closes it after the test, and Tauri then
 * ends the process, with it every test that follows.
 */
@RunWith(AndroidJUnit4::class)
class BiometricBoxTest {
  private val account = "AAAAAAAAAAAAAAAAAAAAAA"

  @Test
  fun sealsNothingWithoutAnEnrolledFinger() {
    val context = InstrumentationRegistry.getInstrumentation().targetContext
    val manager = context.getSystemService(BiometricManager::class.java)
    assertEquals("none", BiometricRules.usable(manager.canAuthenticate(BIOMETRIC_STRONG)))
    val box = BiometricBox(context, Executors.newSingleThreadExecutor())
    val answer = CompletableFuture<BoxAnswer>()
    box.seal(account, byteArrayOf(1), byteArrayOf(2), PromptText("Test", "Cancel")) { answer.complete(it) }
    assertNull(answer.get(30, TimeUnit.SECONDS).data)
    assertEquals("missing", box.keyState(account))
  }
}
