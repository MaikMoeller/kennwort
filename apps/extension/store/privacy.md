# Permissions and privacy answers

What to paste into **Privacy** (Chrome Web Store) and **Notes for reviewers** (Firefox Add-ons).
`store.test.ts` fails when the list of permissions differs from the manifest.

## Single purpose

Kennwort is a password manager: it finds, fills in, generates and saves the logins a person keeps on
their company's own Kennwort server, and warns when a saved password is typed on another website.

## Permissions

### `storage`

Keeps the unlocked keys in `storage.session` (memory only, cleared on lock) and the encrypted account state in `storage.local`.

### `alarms`

Locks the password manager after the lock time, even when the popup is closed.

### `activeTab`

Reads the address of the open tab after the person opens the popup, to show the logins for that website.

### `webNavigation`

Reads the addresses of a tab's frames from the browser, so that a password goes only into the page itself or a frame of the same origin and never into an embedded page of another website.

### Host access (content scripts on `https://*/*` and `http://*/*`)

Any website can have a login form: the content scripts place the menu at login fields, offer to save a submitted login, warn about a saved password on another website and answer passkey requests.

## Remote code

No. All code is in the package, and the Content Security Policy allows only the extension's own
scripts (`script-src 'self'`).

## Where data goes

The extension sends data to one place: the Kennwort server whose address the person enters. The
developers receive nothing; there are no analytics, no ads and no third parties. In code:
`src/account/server-api.ts` binds every request to that one origin.

| Data | Leaves the browser? |
| --- | --- |
| Passphrase, Secret Key, unlocked keys | no |
| Entries: usernames, passwords, website addresses, one-time code keys, passkeys | yes, to the person's own server, end-to-end encrypted; a login found on a page only after **Save** |
| Encrypted account state: settings such as the websites chosen with **Never for this site**, and what the devices have checked | yes, to that server, end-to-end encrypted; a website's host as soon as the person chooses **Never for this site**, without saving a login |
| Account ID, public keys and signatures for signing in | yes, to that server, readable for it |
| A random device ID and the device's name, such as “Chrome · Linux · Extension” | yes, to that server, readable for it: they make up the device list. In Firefox the name is only “Extension” unless the person allowed technical data |
| IP address and the browser's own `User-Agent` line | seen by that server, as with every request of a browser |
| Other pages visited, page content, typed passwords | no; compared on the device |

The public text is [Privacy](https://kennwort.app/datenschutz.html#browser-erweiterung)
(`docs/datenschutz.md`). Both stores ask for it: it is the privacy policy.

## Chrome: data usage

- **Authentication information**: yes. The extension handles passwords, and they leave the device,
  encrypted.
- **Other user data**: yes, once the dashboard offers it (announced for January 2027): “A random
  device ID and the name of browser and system, sent to the user's own server for its device list.”
- Every other category: no. The dashboard's own definitions decide; read them while ticking.
- The three certifications (no sale, no use beyond the single purpose, no use for creditworthiness)
  are true of the code. The Limited Use statement the policy asks for is on the privacy page.

## Firefox: `data_collection_permissions`

The manifest declares `"required": ["authenticationInfo"]`. Mozilla counts as transmission any data
“handled outside of the add-on or the local browser” and has no exception for encrypted data or for
a server the person chose, so `none` would be wrong. Firefox shows this when installing.

It also declares `"optional": ["technicalAndInteraction"]`, Mozilla's name for device and browser
info. Firefox offers it with a switch when installing and later in `about:addons`. The extension reads
the answer with `permissions.getAll()` (`src/account/device-name.ts`): only if it is allowed does the
device's name say browser and system, otherwise, and whenever the answer is missing or unclear, it is
“Extension”. Nothing else depends on it. A change applies from the next sign-in.

Not declared, and open (`README.md`, “Decide first”): `personallyIdentifyingInfo` for the random
account ID and device ID, and `browsingActivity` for the hosts in saved logins and in **Never for this
site**, which leave the browser only encrypted.
