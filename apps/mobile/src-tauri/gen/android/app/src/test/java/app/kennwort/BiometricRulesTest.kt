package app.kennwort

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

/** The numbers are Android's documented ones, written out so a wrong constant shows */
class BiometricRulesTest {
  @Test
  fun everyAccountHasItsOwnKey() {
    assertEquals("kennwort-biometric/AAAA", BiometricRules.alias("AAAA"))
    assertNotEquals(BiometricRules.alias("AAAA"), BiometricRules.alias("BBBB"))
  }

  @Test
  fun onlyAnEnrolledStrongSensorIsReady() {
    assertEquals("ready", BiometricRules.usable(0))
    assertEquals("busy", BiometricRules.usable(1))
    assertEquals("none", BiometricRules.usable(11))
    // No sensor, and one with an unpatched security flaw
    assertEquals("unsupported", BiometricRules.usable(12))
    assertEquals("unsupported", BiometricRules.usable(15))
  }

  @Test
  fun lockoutAndCancelAreToldApart() {
    assertEquals("locked-out", BiometricRules.promptError(7))
    assertEquals("locked-out", BiometricRules.promptError(9))
    for (code in listOf(3, 5, 10)) assertEquals("cancelled", BiometricRules.promptError(code))
    for (code in listOf(1, 2, 8, 11, 12, 99)) assertEquals("failed", BiometricRules.promptError(code))
  }
}
