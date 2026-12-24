package app.kennwort.autofill

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * K-802, emulator end to end (nightly workflow android-emulator.yml, never a merge gate): with
 * Kennwort chosen as the autofill service, another app's login form gets Kennwort's suggestion,
 * and tapping it fills nothing yet: it opens Kennwort to unlock and pick an entry.
 *
 * The login form is a real other app: its own package and process, started and read only from
 * outside, as this test runs inside Kennwort's process.
 */
@RunWith(AndroidJUnit4::class)
class AutofillServiceTest {
  private val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
  private val otherApp = InstrumentationRegistry.getInstrumentation().context.packageName
  private val fields = By.pkg(otherApp).clazz("android.widget.EditText")
  private val suggestion = By.text("Fill with Kennwort")

  /** Starts the login form, or brings it back to the front as it was left */
  private fun showLoginForm() {
    device.executeShellCommand("am start -W -n $otherApp/${LoginScreenActivity::class.java.name}")
    // Kennwort's own activity, waiting for a pick, may lie on the form: going back picks nothing
    if (!device.wait(Until.hasObject(fields), 5_000)) device.pressBack()
    assertTrue("The login form is on screen", device.wait(Until.hasObject(fields), 10_000))
  }

  @Test
  fun offersTheSuggestionAndFillsNothingWithoutUnlocking() {
    val service = device.executeShellCommand("settings get secure autofill_service")
    assertTrue("Kennwort must be the autofill service", service.startsWith("app.kennwort/"))
    showLoginForm()
    assertEquals("Username and password", 2, device.findObjects(fields).size)
    device.findObjects(fields).last().click()
    val shown = device.wait(Until.findObject(suggestion), 10_000)
    assertNotNull("Kennwort's suggestion is offered", shown)
    shown.click()
    // The tap opens Kennwort (its unlock screen), not a filled form
    assertTrue("Kennwort opens", device.wait(Until.hasObject(By.pkg("app.kennwort").depth(0)), 10_000))
    showLoginForm()
    // A filled password would show as dots, not as an empty text
    assertEquals(listOf("", ""), device.findObjects(fields).map { it.text.orEmpty() })
  }
}
