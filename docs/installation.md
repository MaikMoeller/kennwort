---
title: Installation
description: >-
  Run Kennwort yourself: the image from ghcr.io with Docker Compose or Podman Quadlet, Caddy
  in front for TLS, the settings and what the image is made of.
---

# Installation { #installation }

Kennwort is a small server with a SQLite database. It stores entries and vaults only
encrypted, plus public keys, the names of the company and its members and what it needs for signing in; decryption happens only on the devices
([Security overview](sicherheit.md)). It runs well on a small server, a NAS or
a VM. A reverse proxy with TLS belongs in front of it; the files in `docker/` use Caddy for that.

## What you need { #was-du-brauchst }

- a server with Docker and Docker Compose, or Podman version 5 or later with systemd;
- a DNS name that points to the server, such as `kennwort.weber-haustechnik.de`, and ports
  80 and 443 reachable from outside (Caddy uses them to get the certificate from Let's Encrypt);
- the image `ghcr.io/speicherstadt/kennwort` (amd64 and arm64). It comes with every release, see
  [Updates](updates.md).

## With Docker Compose { #mit-docker-compose }

From the repository you need `docker/compose.yaml`, `docker/Caddyfile` and
`docker/kennwort.env.example`:

```sh
mkdir kennwort && cd kennwort
curl -fsSLO https://raw.githubusercontent.com/Speicherstadt/kennwort/main/docker/compose.yaml
curl -fsSLO https://raw.githubusercontent.com/Speicherstadt/kennwort/main/docker/Caddyfile
curl -fsSL -o .env https://raw.githubusercontent.com/Speicherstadt/kennwort/main/docker/kennwort.env.example
chmod 600 .env
```

In `.env` you fill in:

| Setting | Value |
| --- | --- |
| `KENNWORT_DOMAIN` | the DNS name, such as `kennwort.weber-haustechnik.de` |
| `KENNWORT_AUTH_SECRET` | at least 32 random characters, generated once: `openssl rand -base64 48` |
| `KENNWORT_SETUP_CODE` | at least 16 characters; the first owner creates the company with it |

Then:

```sh
docker compose up -d
docker compose ps        # kennwort: healthy
```

Jonas opens `https://kennwort.weber-haustechnik.de`, enters the setup code and creates
Weber Haustechnik ([Account and unlocking](konto.md)). If you want to create more companies, keep the
code; otherwise delete the line from `.env` and restart (`docker compose up -d`).

`compose.yaml` limits the logs of both containers to five files of 10 MB each (`logging:`); without
that, Docker would keep every line, and the server writes one per request. With Quadlet they go to the
journal, which systemd limits itself.

## With Podman Quadlet { #mit-podman-quadlet }

`docker/quadlet/` contains the same two containers as systemd units: `kennwort.container`,
`kennwort-caddy.container`, a network and three volumes. As root:

```sh
mkdir -p /etc/kennwort
cp docker/quadlet/* /etc/containers/systemd/
cp docker/Caddyfile /etc/kennwort/Caddyfile
cp docker/kennwort.env.example /etc/kennwort/kennwort.env
chmod 600 /etc/kennwort/kennwort.env
# fill in KENNWORT_DOMAIN, KENNWORT_PUBLIC_URL, KENNWORT_AUTH_SECRET and KENNWORT_SETUP_CODE
systemctl daemon-reload
systemctl start kennwort-caddy      # starts kennwort too
```

With Quadlet you set `KENNWORT_PUBLIC_URL=https://<domain>` yourself; Compose derives it from
`KENNWORT_DOMAIN`.

Both examples name a fixed version of the image, never `latest`: Compose through
`KENNWORT_VERSION` in `.env`, Quadlet in the `Image=` of `kennwort.container`. So an update happens
only when you raise the version ([Updates](updates.md)).

## Caddy and the security headers { #caddy-und-die-sicherheits-kopfzeilen }

The server delivers the web app itself (`KENNWORT_WEB_ROOT=/app/web` in the image) and sets every
security header itself: the Content Security Policy, HSTS and the others from the table in the
[security design](sicherheitsdesign.md#p-16-ausgelieferter-code). `docker/Caddyfile` therefore
only passes requests on, except for the [operator status](verwaltung.md#betreiber-auskunft), which should
not be reachable from outside:

```text
{$KENNWORT_DOMAIN} {
	request_body {
		max_size 2MiB
	}

	@operator path /operator /operator/*
	respond @operator 404

	reverse_proxy kennwort:8100
}
```

`request_body` passes on at most 2 MiB of a request; the server does not accept more either ([Limits](verwaltung.md#grenzen)). Another reverse proxy should do the same.

Do not set any of these headers a second time in the proxy: two CSP headers both apply, two
`Strict-Transport-Security` headers are an error. With `KENNWORT_BEHIND_PROXY=true` (set by Compose and
the example for Quadlet), the rate limits count the address that Caddy, from a private
network or over loopback, appended last to `X-Forwarded-For` (exactly one proxy; `X-Forwarded-For`
from any other peer is ignored).

If Caddy is to deliver the web app itself, use `docker/Caddyfile.static`: it passes only
`/api`, `/auth` and `/health` on to the server and sends exactly the headers of the table for the web app's
files, behind https. A test compares every value with the code
(`apps/server/src/deploy/deploy.test.ts`); never change them only there. You then start the server without
`KENNWORT_WEB_ROOT` and put the web build (`/app/web` in the image or `kennwort-web-<version>.tar.gz`
from the release) under `/srv/kennwort-web` in the Caddy container.

## Settings { #einstellungen }

The server reads only environment variables; the image sets `KENNWORT_PORT=8100`,
`KENNWORT_DATABASE=/data/kennwort.db` and `KENNWORT_WEB_ROOT=/app/web`.

| Setting | Default | Meaning |
| --- | --- | --- |
| `KENNWORT_PUBLIC_URL` | `http://localhost:8100` | the address people open, exactly, with scheme and port; passkeys are tied to its host, and signing in works only under this address ([below](#eine-adresse)); with `https://` the server sets HSTS |
| `KENNWORT_AUTH_SECRET` | – | signs sessions, at least 32 characters, never change it (otherwise everyone has to sign in again) |
| `KENNWORT_SETUP_CODE` | – | creates new companies (`POST /auth/setup`), at least 16 characters, never appears in the log |
| `KENNWORT_BEHIND_PROXY` | `false` | `true` behind a reverse proxy |
| `KENNWORT_LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error`; a log never contains a secret |
| `KENNWORT_LOG_ADDRESSES` | `true` | IP addresses in the security log (failed sign-ins, locks, limits), `false` leaves them out ([Administration](verwaltung.md#sicherheits-log), [Privacy](datenschutz.md#das-log-des-servers)) |
| `KENNWORT_PUSH`, `KENNWORT_PUSH_SUBJECT`, `KENNWORT_PUSH_HOSTS` | on | web push, see [Notifications](mitteilungen.md) |
| `KENNWORT_PWNED_URL` | Pwned Passwords | breach check through the server, `off` turns it off ([Entries](eintraege.md)) |
| `KENNWORT_OIDC_*` | – | identity provider, see [Single sign-on and deep links](anmeldedienst.md) |
| `KENNWORT_UPDATE_CHECK` | `true` | update notice to owners and admins, `false` turns it off ([Updates](updates.md)) |
| `KENNWORT_LIMIT_VAULTS`, `KENNWORT_LIMIT_VAULTS_PER_ACCOUNT`, `KENNWORT_LIMIT_VERSIONS`, `KENNWORT_LIMIT_STORAGE_MB`, `KENNWORT_LIMIT_ATTACHMENT_MB`, `KENNWORT_LIMIT_ATTACHMENT_STORAGE_MB` | see [Limits](verwaltung.md#grenzen) | upper limits per company and account: vaults, versions per entry, storage, size and storage of attached files |
| `KENNWORT_BACKUP_DIR`, `KENNWORT_BACKUP_INTERVAL_HOURS`, `KENNWORT_BACKUP_KEEP`, `KENNWORT_BACKUP_MAX_AGE_HOURS` | off | automatic backups and the notification about an old backup, see [Backups](backup.md#automatische-backups-einrichten) |
| `KENNWORT_OPERATOR_TOKEN` | – | opens the [operator status](verwaltung.md#betreiber-auskunft), at least 32 characters, never appears in the log; without it there is no status |

### One address { #eine-adresse }

Setting up a company, accepting an invitation and a sign-in with passphrase or Recovery Key count only for the address in `KENNWORT_PUBLIC_URL`, so that a foreign
server cannot pass it on to yours. Upper case, a slash at the end and the default port make no
difference; another scheme, port or host name does. This applies to the web app, the
extension, the mobile app and the CLI alike.

If someone opens the server under another address, such as its IP address or a second host name, the client says
that the server is set up for another address, and the security log has a line
[`sign-in-other-address`](verwaltung.md#sicherheits-log) with both. That does not count as a failed attempt.
Adding a device and company recovery likewise work only between devices that use the same address.
Correct the setting and restart, or have people use the configured address; redirect further
host names to it in the reverse proxy. The extension, the mobile app and the CLI follow no redirect and need
the configured address itself.

## The image { #das-image }

- **Built in stages**: Bun (the same version as `packageManager` in `package.json`) builds the
  server with `bun build --compile` and the web app including `release.json` and `release.sig`; what
  remains at runtime is `gcr.io/distroless/cc-debian12:nonroot` with these two things, without a shell and
  without a package manager.
- **Without root**: The server runs as user 65532; only `/data` is writable. Compose and
  Quadlet start it with a read-only file system, without capabilities and with
  `no-new-privileges`.
- **Health check**: `kennwort-server health` asks the server's `/health` inside the container (the image has
  no curl). `/health` answers only when the database answers.
- **Verifiable**: The web app in the image is byte for byte the one of the release; the release workflow
  compares `release.json` and `release.sig`, and anyone can rebuild the build
  ([Rebuilding and comparing](sicherheitsdesign.md#nachbauen-und-vergleichen-k-408)). In addition,
  release images after 0.2.0-rc.1 carry a signed build provenance and a software bill of materials (SBOM):
  [Verifying a release](updates.md#ein-release-pruefen).

To build it yourself, in the repository:

```sh
docker build -f docker/Dockerfile -t kennwort .
```

Without `--build-arg SOURCE_DATE_EPOCH=<sequence-number>` the web app gets the build time as its sequence number
and is signed with the test key: good for trying out, not for production.

## Without containers { #ohne-container }

The release contains `kennwort-server-<version>-linux-x64` and `-linux-arm64` as well as the web build
as `kennwort-web-<version>.tar.gz`. You start the server with the same environment variables,
for example as a systemd service under a user of its own, with `KENNWORT_WEB_ROOT` pointing to the unpacked
web build and a reverse proxy in front. The server reads settings only from its environment, not from an `.env`
in its folder; under systemd, `EnvironmentFile=` names such a file.

Next: [Backups](backup.md) and [Updates](updates.md).
