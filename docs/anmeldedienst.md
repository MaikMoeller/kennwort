---
title: Single sign-on and deep links
description: >-
  Connect Kennwort to an existing identity provider (OpenID Connect): Keycloak, Authentik,
  Entra ID. Let new people join, why the identity provider never gets a key – and how
  other apps point to vaults and entries with a deep link.
---

# Single sign-on and deep links { #anmeldedienst-und-deep-links }

If your company already has an identity provider – Keycloak, Authentik, Entra ID or, in the
Speicherstadt suite, Kontext –, Kennwort can use it. This is an addition: Kennwort still has
its own accounts with passphrase, Secret Key and passkey.

## What the identity provider may do – and what not { #was-der-anmeldedienst-darf-und-was-nicht }

Kennwort encrypts end to end. The identity provider changes nothing about that:

- It only confirms **who** is signing in.
- It never gets a key and never hands one out. Unlocking always takes your
  passphrase and your Secret Key, which the identity provider never sees.
- If you sign in through it although you already have an account, it gives you **no session**: you
  end up at the unlock screen and sign in as always. So even a hijacked identity provider gets
  neither to your encrypted entries nor to admin rights in Kennwort.
- Through it, a new person only gets an account **without a vault**. Only once an owner or
  an admin has compared the code of their keys with them are they confirmed.

How this is protected in detail is described in the [Security design](sicherheitsdesign.md#p-25-anmeldung-uber-openid-connect).

## For everyone: link your account { #fur-alle-konto-verknupfen }

Under **Settings → Identity provider** you link your account to your sign-in at the
identity provider. Kennwort recognizes you by the identity provider's fixed identifier (`sub`), never by
your e-mail address. Someone who is blocked at the identity provider still gets into Kennwort with
their passphrase: remove the person from the company under **Team → Members**.

## Letting new people join { #neue-personen-aufnehmen }

1. An owner or an admin turns on “Let new people join via …” under **Settings → Identity
   provider** and passes on the **Link to join**.
2. The new person opens the link, signs in at the identity provider, sets their passphrase
   and saves their recovery kit – as with an invitation.
3. Kennwort then shows them two codes: **Your code** and **The company's code**. They find both
   later under **Members → Your code**.
4. In the member list they appear with “Compare code”. The owner or admin opens it,
   reads out the company's code and compares the person's code, ideally in person or on the
   phone. If every digit matches, they confirm with **Code matches**.

Until then the new person has no vault of the company and cannot get one. An account that
someone else slipped in would have a different code.

## For operators: settings { #fur-betreiber-einstellungen }

The identity provider is set up by the operator of the server:

| Setting | Meaning |
| --- | --- |
| `KENNWORT_OIDC_ISSUER` | Address of the identity provider (issuer), with `https://`; without it, sign-in with OpenID Connect is off |
| `KENNWORT_OIDC_CLIENT_ID` | Client ID you created at the identity provider |
| `KENNWORT_OIDC_CLIENT_SECRET` | Client secret (confidential client); without it Kennwort signs in as a public client with PKCE |
| `KENNWORT_OIDC_SCOPES` | Scopes, default `openid profile`; must contain `openid` |
| `KENNWORT_OIDC_NAME` | Label of the “Sign in with …” button, default “OpenID Connect” |

At the identity provider you create a client of the type “Authorization Code”, with the
redirect address `https://<your Kennwort address>/auth/oidc/callback` (from
`KENNWORT_PUBLIC_URL`). Kennwort requires PKCE (S256) and a signed ID token (RS256, PS256,
ES256 or EdDSA). The client secret is never in the log and never goes to a browser.

### Keycloak { #keycloak }

- Create a client: *Client authentication* on, *Standard flow* on, *Valid redirect URIs* as above,
  under *Advanced* set “Proof Key for Code Exchange Code Challenge Method” to `S256`.
- `KENNWORT_OIDC_ISSUER=https://sso.example.de/realms/<realm>`

### Authentik { #authentik }

- *Applications → Providers → OAuth2/OpenID Provider*, *Client type* “Confidential”, redirect URI
  as above, choose a signing key (otherwise Authentik signs with HS256, which Kennwort rejects).
- `KENNWORT_OIDC_ISSUER=https://auth.example.de/application/o/<slug>/` (with the slash at the end,
  exactly as in the discovery).

### Microsoft Entra ID { #microsoft-entra-id }

- *App registrations → New registration*, platform “Web”, redirect URI as above; under
  *Certificates & secrets* a client secret.
- `KENNWORT_OIDC_ISSUER=https://login.microsoftonline.com/<tenant-id>/v2.0`

## Deep links { #deep-links }

Other apps can point to a vault or an entry, only by its ID:

- `https://<your Kennwort address>/vaults/<vault-id>` and `/vaults/<vault-id>/<entry-id>`
- `web+kennwort://vault/<vault-id>/entry/<entry-id>` opens the installed web app;
  `web+kennwort://entry/<entry-id>` works too.

A link never carries a secret and opens nothing by itself: if Kennwort is locked, unlocking comes
first, and after that you see only what you may read anyway.

## Not there yet { #noch-nicht-da }

**SCIM** for creating and removing accounts from the identity provider is postponed. Kennwort
could not remove an account on its own anyway, because the key change is made by the device of an
admin.
