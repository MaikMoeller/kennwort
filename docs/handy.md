---
title: Phone and app
description: >-
  Kennwort on your phone: the web app to install (PWA), the extension in Firefox for Android and
  the app for Android (not yet tried on any device) with system-wide filling; the code for iOS is ready.
---

# Phone and app { #handy-und-app }

On the phone, Kennwort comes in two ways, side by side for good: the web app, which you install
without an app store, and an app for Android and iOS that fills in all apps. In Firefox for
Android, the [browser extension](extension.md) runs as well.

| Offering | Status | Filling on the phone |
| --- | --- | --- |
| Web app (PWA) | available | Copy with one tap |
| Extension in Firefox for Android 142 and later | available | Inline menu shows matches; copy from the popup |
| App for Android and iOS | on Android connected to the server and with an autofill service, no release yet (last build phase) | on Android in other apps and browsers; iOS and passkeys to follow |

## The web app { #die-web-app }

Open the address of your Kennwort server in the browser and install it:

- **Android**: in the browser menu **Install app** or **Add to Home screen**.
- **iPhone and iPad**: in Safari **Share → Add to Home Screen**.

On the phone, Kennwort shows one screen at a time and the tab bar at the bottom. The web app
accepts only updates that are signed by the Kennwort project and match the signature file by
file; if your server delivers anything else, the previous version stays active
([Installing as an app](konto.md#als-app-installieren)). Without a connection you can still unlock
and read your entries ([Without a connection](konto.md#ohne-verbindung)).

The web app suits temporary staff, shared devices, site tablets and everyone who does not want to
or may not install anything.

## The app { #die-app }

The app for Android and iOS is the last build phase in the [project plan](plan.md#handy-und-mobile-app).
It is a Tauri 3 app (3.0.0-alpha.6; Tauri 3 is not stable yet) in `apps/mobile` that shows exactly
the build of the web app, with the same interface and the same
[cryptography](kryptografie.md).

### Status { #stand }

| What | Android | iOS |
| --- | --- | --- |
| Connection to your own server | available | missing, comes with the build on the Mac |
| Live sync of notifications and vaults | available | – |
| Filling in other apps and browsers | available (autofill service) | AutoFill extension with passkeys to follow |
| Files of an entry | attach and look at images and text, not yet tried on a real phone; no saving | – |
| Clearing the clipboard, screen protection | available | copies like the web app |
| Unlocking with fingerprint or face | built, not yet tried on a real phone ([more](#fingerabdruck-oder-gesicht)) | not yet |
| Sign-in via OIDC | not yet | not yet |
| Release | none yet, only debug APKs for testing | never built yet |

Until the first release, the web app is the way to go on the phone.

### Connecting to the server { #mit-dem-server-verbinden }

At first start the app asks for the address of your Kennwort server, like the
[extension](extension.md): it is on your recovery kit, for example
`https://kennwort.weber-haustechnik.de`. Only HTTPS works; the app remembers only the server itself
(scheme, host and port), not the path. After that you sign in as in the web app.

From then on the app talks only to this one server. The interface does not send its requests
to the network itself but to the core of the app, which sends them only to the configured server,
only to its API and without following a redirect; Android checks the certificate
as for any other app. Its content security policy therefore still allows no connection to
any host. For a **different server** you delete the app's data (on Android
**Settings → Apps → Kennwort → Storage → Clear data**) and set it up anew.

The recovery kit, invitation links, one-time links and labels made in the app carry the address of
this server, so they open on any other device.

New notifications and changes by others arrive **live**, as in the web app. For this, too, it is
not the interface that opens the connection but the core of the app: only to the two live streams of
the configured server, without a redirect, and each message may be at most 4 KiB in size and
come no faster than 20 per second (briefly up to 200 at once). If the server sends more,
the app ends the stream and reconnects after a pause: first after 2 seconds, then each time
twice as long, at most after 30 seconds. When locking and signing out, the app closes the stream.
None of this is logged.

[Files](eintraege.md#dateien) of an entry go the same way, in encrypted pieces of 1 MiB, which the core of the app passes on only
to and from the addresses for files. You attach them with the phone's own picker, photos included, and can
look at images and text. **Saving a file on the phone** the app does not offer: its interface has no way to
hand a file to the phone, and building one is a step of its own. Use the web app in the browser for that.

**Websites** of your entries open in the phone's browser (Android; not yet tried on a real phone). The app itself
shows only its own pages.

Not in the app yet: sign-in through your company's identity provider (OIDC). On the
iPhone the connection is still missing entirely; it comes with the build on the Mac.

### Backup and a new phone { #backup-und-neues-handy }

The app is not in Android's backup. The phone holds your Secret Key and the
offline copy of your vaults, and the Secret Key should be only on your devices and on the recovery
kit. That is why the app excludes all its data from the cloud backup (for example in Google Drive) and
from the move from one phone to another. After the move or a reset the app is empty; whether
Android reinstalls the app itself depends on the device.

This is how you set up a new phone:

1. Install the app and enter the address of your server
   ([Connecting to the server](#mit-dem-server-verbinden)).
2. Choose **Connect with another device** and, on a device on which Kennwort is
   unlocked, scan the QR code under **Settings → Add device** ([Connecting a new device](konto.md#neues-gerat-verbinden)). If you no longer
   have an unlocked device, you enter account ID and Secret Key from the
   [recovery kit](konto.md#das-recovery-kit) and your passphrase.

Your entries are stored encrypted on the server and are back afterwards; nothing is lost through
the move. You sign the old phone out under [Devices](konto.md#gerate).

### Unlocking with fingerprint or face { #fingerabdruck-oder-gesicht }

The app on Android 11 or later can unlock with your fingerprint, or with your face if your phone's
face unlock is secure enough. On many phones Android rates only the fingerprint as strong; then
only that works.

To turn it on, unlock Kennwort and choose **Settings → Devices and sign-in → Unlock with
fingerprint or face**. Kennwort asks for your passphrase, and then Android asks for the finger or
face. It applies only to this phone. If you turn it off there, the app deletes its key.

From then on the app asks for the finger as soon as it is locked and in front of you. Your
passphrase always works as well. The lock screen says when only the passphrase helps:

| When | Afterwards |
| --- | --- |
| The phone was restarted | after the passphrase, Android asks for the finger once and it works again |
| It is 7 days since you last typed the passphrase | the same |
| A finger or face was added on the phone, all were removed, or the screen lock was switched off | off until you turn it on again |
| The passphrase was changed or set anew with the Recovery Key, or your keys were renewed | off until you turn it on again |
| The phone was signed out, or its session has ended | off until you turn it on again |

If you cancel Android's question after typing the passphrase, it comes again after the next one.
After several fingers that do not fit, Android locks the sensor for a while; unlock with the passphrase then.

Everyone whose finger or face the phone knows can open Kennwort with it. So leave it off on a
phone you share. Your server learns nothing of it. What protects the key, and what does not, is in the
[security design](sicherheitsdesign.md#p-30-entsperren-mit-biometrie).

### Filling in other apps { #ausfullen-in-anderen-apps }

On Android, Kennwort fills in username and password in other apps and in browsers.
To turn it on: **Settings → Passwords, passkeys & accounts** (depending on the device also **System →
Languages & input → Autofill service**) and choose **Kennwort** there.

This is how it works:

1. You tap a sign-in field. Android shows **Fill with Kennwort**; nothing is in the field
   yet.
2. You tap it. Kennwort opens; if it is locked, you unlock it as usual, with your
   passphrase or [fingerprint or face](#fingerabdruck-oder-gesicht).
3. Kennwort shows only the entries stored for exactly this app or website. You
   choose one, and Kennwort jumps back and fills in username and password. With
   **Don't fill** the field stays empty.

Which entries match:

- **Websites** in the browser (Chrome, Firefox, Edge, Brave, Samsung Internet and others): only the
  exact host, as in the [extension](extension.md), without parent domain or subdomain. A page over
  http gets nothing, and neither does a field in an embedded frame of another domain.
- **Apps**: In the entry, enter `android://` and the app's package name as the website, for example
  `android://com.heizungsapp.monteur`. You see the package name in the app's address in the Play
  Store (`id=…`). Logins from Chrome's password export already bring it along. An app
  never gets the entries of a website, even if it has the same name as the website.

Saving: If you type a new login in an app or on a website, Android asks whether
Kennwort should save it. If you say yes, Kennwort opens the editor with username, password and
app or website; it is saved only when you tap **Save** there.

Kennwort does not fill in one-time codes; you copy those from
the entry.

### Scanning QR codes with the camera { #kamera }

Where Kennwort reads a QR code, for a [one-time code](eintraege.md#einmalcodes-totp) or the
[export from Google Authenticator](import-export.md), you tap **Use camera** and Android asks once whether
the app may use it. The picture stays on the phone and is not saved. The app never asks for the microphone.

If you refuse, Kennwort says so, and you take a picture or screenshot of the code with **Choose image** instead.
From Android 11 on, Android does not ask again after two refusals; on Android 8 to 10 it asks each time until
you tick **Don't ask again**. After that you allow it under **Settings → Apps → Kennwort → Permissions →
Camera**. A phone without a camera can install the app as well.

For [connecting a new device](konto.md#neues-gerat-verbinden) the app has no scanner of its own: you paste the link.

### Clipboard and screen protection { #zwischenablage-und-bildschirmschutz }

If you copy a password, a one-time code or another field, Kennwort clears the
clipboard again: the app on Android after 30 seconds, the web app after 30 seconds or
with your next click after that. The notice after copying says which applies; it is about
the last copy only, as the clipboard holds no other.

- **App on Android**: The app clears only if the clipboard still holds exactly the copied
  value; if you have copied something else in the meantime, that is left untouched. The copy is marked as
  sensitive; from Android 13 on, the system
  then shows no preview of the content. The app allows no screenshots or screen recordings, and
  in the overview of recently used apps it appears empty. Android allows only the app in the
  foreground to read the clipboard: if you are in another app after 30 seconds, the copy
  stays until Android removes it itself.
- **Web app in the browser**: No browser lets a page write to the clipboard on its own;
  it takes a click or key press from you. So Kennwort clears like this:
    - If the 30 seconds are over and you have just clicked or typed in Kennwort, it clears
      immediately.
    - Otherwise it clears with your next click or key press in Kennwort, no matter how much later.
      Keyboard shortcuts with Ctrl or Cmd do not count, so that a paste or copy does not come up
      empty. If you do not come back to Kennwort, the copy stays.
    - The web app never reads the clipboard, so it does not see what is in it. If you have
      copied something elsewhere in the meantime (in another program, on another page, in
      a second tab of Kennwort or in the extension's popup), the next click clears that
      too. If you want to paste it into Kennwort, copy it once more after the first click.
    - What you copy after that in the same Kennwort window stays: a further field with a
      copy button gets 30 seconds of its own, an invitation link or one-time link and
      selected text (Ctrl+C, cutting from a field) are not cleared.
    - If you reload the page, the clearing stays scheduled, but only in the tab in which you
      copied: if you close it or the installed web app, the copy stays. Only the
      time is remembered, never the copied value.
- **Popup of the browser extension**: like the web app as long as the popup is open; in Chrome and
  other Chromium browsers it also clears after 30 seconds without a click. It closes as soon as you
  click next to it, for example to paste the password; then nothing clears any more, and the copy
  stays until you copy something else.
- **Inline menu of the browser extension**: A one-time code that the menu copies (**Copy** or
  “Copy the one-time code after filling in”) is not taken back out of the clipboard by the
  extension ([Extension](extension.md#einmalcodes)).
- **App on iOS**: for now copies like the web app in the browser.

### Updates of the app { #updates-der-app }

The app never loads code from a server. Its interface is in the app, already built, and new
versions come only as a whole app package, signed with the Kennwort project's key: on
Android as an APK from the GitHub releases (for example through Obtainium or an F-Droid repo) or from
the Play Store, on the iPhone from the App Store. Android and iOS accept an update only if it is
signed with the same key as the installed app. That is why the app has
no service worker: the way in which the web app accepts signed releases
([Installing as an app](konto.md#als-app-installieren)) applies only to the web app and stays
unchanged there. As with the web app, entries and vaults go to the
server and back only encrypted.

The app's content security policy (CSP) is at least as strict as the web app's: the same rules,
plus only the internal channel between interface and app; the server does not appear in it. A test compares the two on every run.

### Building it yourself { #selbst-bauen }

The app builds from the repository:

```sh
bun install
bun run --cwd apps/mobile build          # web app in mode "mobile" to apps/mobile/dist
bun run --cwd apps/mobile android:debug  # debug APK, needs Android SDK, NDK and Rust
cd apps/mobile/src-tauri && cargo test --lib --no-default-features  # rules for the server, without SDK
cd apps/mobile/src-tauri/gen/android && ./gradlew testUniversalDebugUnitTest  # autofill logic, after the APK build
```

For Android you need Rust with the targets `aarch64-linux-android` and `x86_64-linux-android`,
the Android SDK (`ANDROID_HOME`), the NDK (`NDK_HOME`) and a JDK 17 or later. The “Android” workflow
on GitHub builds the debug APK on every change to `apps/mobile` and at the push of a button
(**Actions → Android → Run workflow**); the APK is then attached to the run as an artifact. It is
signed with Gradle's debug key and meant only for testing. The same run executes the
unit tests of the autofill service and of unlocking with fingerprint or face. The “Android emulator” workflow starts an Android emulator at
night and at the push of a button, selects Kennwort as the autofill service and checks that a
sign-in form gets the suggestion and that nothing is filled in before unlocking, and that without an enrolled finger no key is made; it does not hold up
a merge. Filling after unlocking is checked before a release by a person on a real
phone.

Fingerprint and face need a real phone with Android 11 or later, too. A person checks before a release:

1. Turn it on, lock, and unlock with the finger; cancel once and type the passphrase instead. Lock again
   and press the home button while Android's dialog is up: back in the app, it asks again or shows the
   button, and the passphrase works.
2. Tap with a finger the phone does not know until Android locks the sensor: the lock screen says so,
   and the passphrase works.
3. Restart the phone: the passphrase is needed, then Android asks for the finger, then the finger unlocks.
4. Enrol another finger in Android's settings: the lock screen says so, and it is off. Turn it on
   again and remove all fingers and faces, then once more and switch off the screen lock: off both times.
5. Turn it on again and off in the settings, lock: the app asks for the passphrase alone.
6. Turn it on again, lock, and switch to flight mode: the finger opens the entries to read. Switch
   flight mode off: within half a minute the app is online again.
7. Lock, switch to flight mode, unlock with the finger, sign the phone out from another device and
   switch flight mode off: the app locks within half a minute and says that the phone was signed out.
   The finger no longer opens Kennwort.
8. Turn it on again and change the passphrase, on the phone and once on another device: off both times,
   and only the new passphrase unlocks.
9. Turn it on again, open a sign-in form in another app, choose **Fill with Kennwort** and unlock with
   the finger.
10. The 7 days: setting the phone's clock changes nothing, as the app counts the time since boot, and
    that is worth trying: the finger still unlocks. To see the period end without waiting, build a debug APK with
    `PASSPHRASE_EVERY_MS` in `apps/web/src/mobile/biometric.ts` set to a few minutes: it asks for the
    passphrase after that. This checks the rule on the phone, not the number; a test checks the 7 days.
    Otherwise leave the phone on for 7 days without typing the passphrase.

The camera and links to websites need a real phone as well. A person checks before a release:

1. Edit a login, tap **Scan QR code → Use camera**: Android asks, and after allowing it the picture appears and
   a setup code is read. Close the dialog: Android's camera dot goes out.
2. Take the permission away in Android's settings, scan again and refuse twice (Android 11 or later):
   each time the message appears, and **Choose image** reads a screenshot of the code. A third time the message comes without a question.
3. Allow it again in the settings: the camera works without another question.
4. Tap the website of an entry: it opens in the phone's browser, and Kennwort stays as it was.

### iOS on a Mac { #ios-auf-einem-mac }

No automatic run builds the iOS app; a human does that on a Mac. The project in
`apps/mobile/src-tauri/gen/apple` was created from Tauri's template but has never been built.
On the Mac:

1. Install Xcode, the Xcode command line tools, [XcodeGen](https://github.com/yonaskolb/XcodeGen),
   Bun and Rust with `rustup target add aarch64-apple-ios aarch64-apple-ios-sim`.
2. In the repository `bun install`, then in `apps/mobile` `bun run tauri ios init`. This generates the
   Xcode project anew from `project.yml`; check changes against the state in the repository and take
   over only what is wanted.
3. `bun run tauri ios dev` starts the app in the simulator, `bun run tauri ios build` builds it.
4. In Xcode, choose the team for signing (`bundle.iOS.developmentTeam` in
   `src-tauri/tauri.conf.json`) and create the bundle ID `app.kennwort` in the Apple account.

### Building iOS AutoFill { #ios-autofill-bauen }

The AutoFill extension (credential provider) is fully written in
`apps/mobile/plugins/autofill/ios` but has never been compiled: without a Mac there is neither Xcode nor
a Swift compiler in the automatic run. It uses the same bridge as the Android autofill service
(see [project plan](plan.md#entscheidungen), “Autofill on iOS”). Three parts:

- `KennwortAutofillCore`: a Swift package with the rules (build the request, host from the
  service identifiers, check the answer strictly, handoff through the App Group) and its tests.
- `Plugin`: the app's Tauri plugin. `src-tauri/build.rs` links it in itself when building for
  iOS; there is nothing to do for it in Xcode.
- `Extension`: the extension's view controller with `Info.plist` and entitlements.

On the Mac, after the steps above:

1. Run the tests of the core: in `apps/mobile/plugins/autofill/ios/KennwortAutofillCore`
   `swift test`. On the Mac this also runs the tests of the sealing with CryptoKit.
2. Create the target: open the Xcode project from `apps/mobile/src-tauri/gen/apple`, **File → New →
   Target… → iOS → AutoFill Credential Provider Extension**, name `KennwortAutofill`, language
   Swift, bundle ID `app.kennwort.autofill`, **Embed in Application** `kennwort_mobile_iOS`. Delete
   the files Xcode creates for it (view controller, storyboard, `Info.plist`, entitlements)
   and instead add the three from `apps/mobile/plugins/autofill/ios/Extension` to the target with **Add
   Files… → Reference files in place**.
3. Link the core: **File → Add Package Dependencies… → Add Local…**, choose the folder
   `KennwortAutofillCore` and add the products `KennwortAutofillCore` and
   `KennwortAutofillApple` to the target `KennwortAutofill` (not to the app, which gets them
   through the plugin).
4. Settings of the target `KennwortAutofill`:
   - **General**: Minimum Deployments iOS 17.0.
   - **Build Settings**: `INFOPLIST_FILE` to `…/Extension/Info.plist`,
     `CODE_SIGN_ENTITLEMENTS` to `…/Extension/KennwortAutofill.entitlements` (paths relative to the
     project), `GENERATE_INFOPLIST_FILE` to `NO`.
   - **Signing & Capabilities**: the same team as the app, **AutoFill Credential Provider** and
     **App Groups** with `group.app.kennwort`.
5. For the app (`kennwort_mobile_iOS`), also turn on **App Groups** with
   `group.app.kennwort` under **Signing & Capabilities**; the app's entitlements already carry the
   group. In the Apple account, create the app ID `app.kennwort.autofill` and the App Group.
6. The extension's `Info.plist` already carries what iOS reads: `NSExtensionPointIdentifier`
   `com.apple.authentication-services-credential-provider-ui`, `NSExtensionPrincipalClass`
   `$(PRODUCT_MODULE_NAME).CredentialProviderViewController` and under `NSExtensionAttributes` →
   `ASCredentialProviderExtensionCapabilities` `ProvidesPasswords` = YES, `ProvidesPasskeys` = NO.
   Change none of this without adapting the security design.
7. Build it and bring it to a device or the simulator: `bun run tauri ios dev` or in Xcode
   **Product → Run** with the app's scheme.
8. Turn it on: **Settings → General → AutoFill & Passwords** (before iOS 18:
   **Settings → Passwords → Password Options**) and choose **Kennwort** there.
9. Try it out: in Safari, open a sign-in page over https, tap the password field, and above the
   keyboard choose **Passwords** and then **Kennwort**. The extension asks you to switch to
   Kennwort; unlock there, choose the entry and jump back with the arrow at the top left.
   Username and password are then in the form. **Don't fill** cancels.

What the extension deliberately does not do: it never fills without a choice in the app, suggests
nothing above the keyboard (no entries in iOS's store) and puts no key in the
keychain. Passkeys come later.
