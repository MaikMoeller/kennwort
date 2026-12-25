---
title: Development
description: >-
  How Kennwort is built: the layout of the monorepo, language, code style, the rules for Solid 2.0 and the
  sources every detail rests on.
---

# Development { #entwicklung }

How a contribution comes about is described under [Contributing](mitwirken.md), what gets built next in the
[build list](https://github.com/Speicherstadt/kennwort/blob/main/BAULISTE.md), why it is built this way in the
[project plan](plan.md). The commands for all checks and the ports for tests are in the skill
[`checks`](https://github.com/Speicherstadt/kennwort/blob/main/.agents/skills/checks/SKILL.md).

## Layout { #aufbau }

A monorepo with Bun workspaces; which package contains what is listed in the
[README](https://github.com/Speicherstadt/kennwort#development). `packages/crypto` uses only `@noble/*`, the
extension builds with Solid, Vite and `@crxjs/vite-plugin`.

The server is deliberately not trusted: every change to a membership is signed, every ciphertext is bound to
its entry, vault and version (AAD), and the client checks both. A test server that deliberately misbehaves
replays the attacks of the ETH study
([Security design](sicherheitsdesign.md)).

Test data: the company “Weber Haustechnik” with Jonas, Anna, Sandra, Max, Tim and Lea.

## Conventions { #konventionen }

### Language { #sprache }

- Code, comments and commits in English; `README.md` and `docs/` only in English;
  issues and pull requests in German.
- The app in German and English through Paraglide (`messages/de.json`, `messages/en.json`), for every text
  of every interface, including the extension and the mobile app, because they all share `packages/ui`.
  `_locales/` only for what browsers and stores read (name, description and texts of the extension's manifest).

### Technology { #technik }

The technology follows `tech-stack.md` in firsttris/workflows, with four deviations that the
[project plan](plan.md#stack) gives reasons for: Solid 2 instead of React for the web app too, no TanStack Start
and no SSR, Tauri 3 instead of Tauri 2, and Paraglide in the extension too. Tauri 3 comes as the last phase so
that it is as stable as possible by then; otherwise the latest alpha or 2.x. The loop builds only Android; the
iOS app is built by a human on a Mac.

The interface is in the style of shadcn without a component library: native `<dialog>`, the Popover API,
CSS Anchor Positioning, our own `cn()` and `variants()`, Tailwind 4, Geist and Zinc tokens; the details
are in [`DESIGN.md`](https://github.com/Speicherstadt/kennwort/blob/main/DESIGN.md).

### Code style { #code-stil }

- Clean code, written functionally: clear names, small functions that do one thing, dependencies are passed
  in, no duplication and no dead code, comments say why. The ideas behind SOLID and the design patterns are
  welcome as functions, data and closures, never as classes, inheritance or class hierarchies.
- Pure functions that take data and return data, side effects at the edge; function components,
  no classes; errors as values.
- What goes between client and server as JSON is described by Zod schemas in `packages/core`, except for Better
  Auth's own endpoints. The server's own routes send JSON answers only through `reply` and `refuse`
  (`apps/server/src/web/reply.ts`; live streams excepted), and a `Call` with a body names the schema the server
  reads it with. A missing field or a wrong type then does not compile; lengths, formats and extra fields are
  not reliably caught by the compiler.
- No `let` in production code (tests and test helpers excepted): first extract a function that returns the
  value, otherwise `const` with expressions, map/filter/reduce or Array.from; an empty `{} as …` that
  `Object.assign` or assignments fill later is no substitute for `const`; the old places are listed in
  `.checks/let.txt` (`checks let`).
- A file does one thing: above ~400 lines it is split, a function above ~80. A refactor does not change
  behavior.

## Solid 2.0 { #solid-20 }

The interface is Solid 2.0 (`solid-js` and `@solidjs/web` 2.x, stable since 11/2026). Its API and behavior
differ a lot from 1.x, and most of what is known about Solid applies to 1.x: do not guess.

- Before any work on Solid code, read `docs/solid-2.0/`, `MIGRATION.md` first; the API is in
  `docs/solid-2.0/CHEATSHEET.md`, the design of each area in the numbered RFCs. The skills
  `solid-2.0`, `solid-2.0-cheatsheet` and `reactivity-diagnostics` carry the same from the package `solid-js`.
  When in doubt, look it up there.
- Never from 1.x: `createResource`; `classList`; `on(...)`; `createEffect` with one function;
  `Suspense`/`ErrorBoundary`/`SuspenseList`, `resource.loading`/`refetch`/`mutate`,
  `startTransition`/`useTransition`; `batch`; `createComputed`; `onMount`; `mergeProps`/`splitProps`;
  `produce`, path setters and `unwrap`; `createMutable`; `Index`; `Context.Provider`; `onError`/`catchError`;
  `use:`, `attr:`, `bool:`, `on:` and lowercase `onclick`; `/*@once*/`; imports from `solid-js/web`
  or `solid-js/store`; `onCleanup` in a ref callback.
- Instead: an async `createMemo` (or `createStore(fn)`) under `<Loading>`, `isPending`, `latest`,
  `refresh`; `class` with an object or array; `createEffect(compute, apply)` with the cleanup as the return
  value of apply; `action(...)` with `createOptimistic`/`createOptimisticStore` for optimistic changes; `flush()`
  only where a synchronous point is really needed; `onSettled`; `merge`/`omit`; draft setters and `snapshot`;
  `<For keyed={false}>`; `<Ctx value>`; `<Errored>`; ref factories; `untrack` for a read that is deliberately
  done once; imports from `@solidjs/web` and `solid-js`.
- Behavior that compiles but still thinks in 1.x:
    - A setter changes what a read returns only once the batch runs (next microtask or
      `flush()`): read the value you wrote from a variable, not from the signal.
    - A reactive value read in the body of a component, in the apply of an effect or in a ref callback
      is read once and never updated: read it in JSX, a memo or the compute function of the
      effect.
    - Writing reactive state in the body of a component, in a memo or in the compute of an effect
      throws in the dev build.
    - `createRoot` inside an owner is disposed with it; refs have no owner; effects need
      one.
    - The second argument of `createMemo` is options, not an initial value; memos are lazy.
    - Solid omits an attribute with the value `false`. For `spellcheck`, `autocorrect`, `draggable`,
      `contenteditable` and `translate` the browser's default then applies: write the string
      (`spellcheck="false"`). A field with a key, code or link gets `{...verbatim}` from
      `@kennwort/ui` (no spell checking, no capitalization, no autocorrect).
- Checks: `bun run lint` runs `scripts/check-solid2.ts` (the patterns above); the tests of the interface
  run on Solid's dev build and fail on every Solid diagnostic such as `[STRICT_READ_UNTRACKED]`
  (`vitest.solid-diagnostics.ts`). Fix the cause; the skill `reactivity-diagnostics` maps each code to
  its repair. Never silence a diagnostic with `untrack`, unless the value must never change.

## Sources { #quellen }

Details rest on the sources, not on memory. Clone them shallowly (`git clone --depth 1`) into a
temporary directory and name the source in comments and commit messages where it decides a
detail:

- **Cryptography**: `paulmillr/noble-ciphers`, `noble-curves`, `noble-hashes`, `noble-post-quantum`; FIPS 203
  (ML-KEM), draft-connolly-cfrg-xwing-kem (X25519 + ML-KEM), RFC 9180 (HPKE), RFC 9106 (Argon2), RFC 5869
  (HKDF), RFC 8439 and draft-irtf-cfrg-xchacha (XChaCha20-Poly1305).
- **Passkeys**: WebAuthn Level 3 (PRF extension), `MasterKale/SimpleWebAuthn`.
- **Threat model**: the ETH Zurich study of password managers under a malicious server (USENIX
  Security 2026); the security whitepapers of Bitwarden, 1Password and Passbolt.
- **Extension**: the docs on Chrome Manifest V3 and on WebExtensions at MDN;
  `crxjs/chrome-extension-tools`.
- **Import formats**: the vendors' export docs; KDBX 4 as `keepassxreboot/keepassxc` reads it; FIDO
  Credential Exchange (CXF/CXP).
- **Mobile**: `tauri-apps/tauri` (3.x), Android's `AutofillService`, Apple's AutoFill Credential Provider.
