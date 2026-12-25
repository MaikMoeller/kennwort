package app.kennwort

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OwnPageTest {
  @Test
  fun theAppsPageIsItsOwn() {
    for (own in listOf("https://tauri.localhost/", "https://tauri.localhost/entries/a?b#c"))
      assertTrue(own, OwnPage.isOwn(own))
  }

  @Test
  fun everythingElseIsNot() {
    val others = listOf(
      "https://shop.example/",
      "https://xn--0.shop.example/",
      "http://tauri.localhost/",
      "https://tauri.localhost:8443/",
      "https://tauri.localhost.example/",
      "https://tauri.localhost@shop.example/",
      "https://a.tauri.localhost/",
      "blob:https://tauri.localhost/x",
      "data:text/html,x",
      "about:blank",
      "intent://x#Intent;scheme=https;end",
      "",
    )
    for (other in others) assertFalse(other, OwnPage.isOwn(other))
  }
}
