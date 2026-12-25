# Notes for reviewers

Paste this into **Notes for reviewers** (Firefox) and, shortened to the test account, into **Test
instructions** (Chrome). Replace every `<…>` first; never commit the filled-in version.

---

Kennwort is an end-to-end encrypted password manager. The extension does nothing without a Kennwort
server, so we run one for this review with made-up data:

- Server: `<https://…>`
- Account ID: `<…>`
- Secret Key: `<…>`
- Passphrase: `<…>`

To test:

1. Open the popup, enter the four values above and choose “Connect and unlock”.
2. The popup lists the logins. Search, copy, and generate a password at the bottom.
3. Open `<address of a login page saved in the test account>` and click the username field: a menu
   shows the matching login. In Chrome a click fills it in. In Firefox it does not and points to
   copying, on purpose: Firefox has no IntersectionObserver v2, with which the extension checks that
   the menu is not covered (clickjacking).
4. Type the password of a saved login into the login page of another website and leave the field:
   the extension warns.

Source code: https://github.com/Speicherstadt/kennwort, tag `<vX.Y.Z>`, license AGPL-3.0. The attached
source package is `git archive` of that tag.

Build (made on Ubuntu, x64; needs Bun 1.5.0, https://bun.sh, or `npm install -g bun@1.5.0`; Bun
runs the open source tools TypeScript, Vite and Tailwind CSS from the npm registry, pinned in
`bun.lock`):

    bun install --frozen-lockfile
    bun run --cwd apps/extension build:firefox   # result: apps/extension/dist/firefox
    bun run --cwd apps/extension build:chrome    # result: apps/extension/dist/chrome

The result is the same, byte for byte, as the files in the submitted ZIP. The code is minified, not
obfuscated.

Two warnings of the validator come from unmodified libraries:

- `DANGEROUS_EVAL`: Zod tests once whether `Function("")` is allowed. The extension's Content
  Security Policy forbids it, and Zod goes on without it.
- `UNSAFE_VAR_ASSIGNMENT`: Solid creates its compiled, static templates through
  `template.innerHTML`; no data goes in there.

The permissions are explained in `apps/extension/store/privacy.md`.
