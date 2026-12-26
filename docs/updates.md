---
title: Updates
description: >-
  Update Kennwort and go back to the old version: fixed versions of the image on ghcr.io,
  the copy before every migration, the update notice for owners and admins and how a release
  is made.
---

# Updates { #updates }

## Updating { #aktualisieren }

The examples name a fixed version of the image, never `latest`: an update happens when you raise the
version, not by itself.

1. Read the notes of the [release](https://github.com/Speicherstadt/kennwort/releases).
2. Make a [backup](backup.md) and fetch it from the server.
3. Enter the new version and start it:

    ```sh
    # Docker Compose: KENNWORT_VERSION=1.2.3 in .env, then
    docker compose pull && docker compose up -d

    # Podman Quadlet: Image=ghcr.io/speicherstadt/kennwort:1.2.3 in
    # /etc/containers/systemd/kennwort.container, then
    systemctl daemon-reload && systemctl restart kennwort
    ```

4. Check that the server is running: `docker compose ps` or `podman ps` shows `healthy`.

The server migrates the database when it starts. If the new version brings migrations, it first
(from 0.2.0 on) writes a copy of the old state next to the database by itself,
`/data/kennwort.db.before-migration-<time>`, checked like a backup and readable only by its
owner; the last three are kept. The log gives the name in the line
`database copied before migrating`. If the copy cannot be written, for example because there is no
space, the server does not migrate and exits with a message; the database stays as it was. The
volume therefore needs free space the size of the database, attached files included, in the long run for up to three copies; with
many files the first start after an update takes longer. The
copy is in the same volume and therefore does not replace the backup from step 2.

The web app then updates itself, but only through the signed release manifest: the
service worker accepts a new version only with a valid signature, matching hashes and a higher
sequence number ([Security design](sicherheitsdesign.md#p-16-ausgelieferter-code)). This way a
server cannot roll back to an older, signed version with a known vulnerability.

Update the extension, the mobile app and the CLI along with the server. If signing in changed between two versions, as
it did when signatures began to name the server, a newer client says that the server is
too old, and an older one only that it did not work, until both are up to date. Nothing is lost, and
neither counts as a failed attempt.

## Back to the old version { #zuruck-auf-die-alte-version }

An older version (from 0.2.0 on) does not start on a database that a newer one has migrated: it
exits with `the database was migrated by a newer Kennwort` and names the version the
database needs. So the only way back is with the state from before the update. Whatever was saved since the
update is then gone ([what the devices show then](backup.md#wiederherstellen)).

1. Stop the server: `docker compose stop kennwort` or `systemctl stop kennwort-caddy kennwort`.
2. Enter the old version again (`KENNWORT_VERSION` in `.env` or `Image=` in the unit, then
   `systemctl daemon-reload`).
3. Restore the old state, with the old version; `<time>` is in the log of the update:

    ```sh
    # Docker Compose
    docker compose logs kennwort | grep "copied before migrating"
    docker compose run --rm kennwort restore /data/kennwort.db.before-migration-<time>

    # Podman Quadlet
    journalctl -u kennwort | grep "copied before migrating"
    podman run --rm -v kennwort-data:/data ghcr.io/speicherstadt/kennwort:1.2.2 \
      restore /data/kennwort.db.before-migration-<time>
    ```

    If the update had no migration, there is no copy and nothing to restore: the old
    version then simply starts again. Instead of the copy, the backup from step 2 works too
    ([Restoring](backup.md#wiederherstellen)).

4. Start: `docker compose up -d` or `systemctl start kennwort-caddy`.

`restore` puts the newer database next to it as `kennwort.db.replaced-<time>` instead of
deleting it, and itself does not accept a backup from a newer version.

## Tags of the image { #tags-des-images }

| Tag | Content |
| --- | --- |
| `x.y.z` | exactly this release |
| `x.y` | the newest release of x.y, that is, with bug fixes |
| `latest` | the newest release |
| `x.y.z-rc.N`, `next` | pre-releases; `latest` stays where it is |

## The update notice { #der-update-hinweis }

When a newer release is out, owners and admins of every company on the server get the
notification “A newer version of Kennwort is out” once, in the bell and, where switched on,
as a push ([Notifications](mitteilungen.md)). Members do not get it.

For this, the server asks ten minutes after it starts and then once a day:

```text
GET https://api.github.com/repos/Speicherstadt/kennwort/releases/latest
Accept: application/vnd.github+json
User-Agent: Kennwort
```

- **Nothing else**: no cookie, no token, no version, no host name, no number of companies
  or accounts. GitHub sees the server's address and that Kennwort runs there, not the addresses of the
  people: the browsers never ask themselves, the CSP stays at `connect-src 'self'`.
- **Fixed host**: The address is in the code, and the server follows no redirect; an answer
  comes from `api.github.com` or not at all. Only `tag_name` is read, as `vX.Y.Z`, at most
  256 KiB, and after 10 seconds it gives up. GitHub does not deliver pre-releases and drafts here.
- **Only a notice**: Nothing is installed. Whoever forges the answer achieves at most an
  unnecessary notification; an update of the web app must still be signed.
- **Once per release**: The version last reported is in the database; a restart does not report
  anything twice.

To turn it off, for example if the server should have no connection to the outside:

```sh
KENNWORT_UPDATE_CHECK=false
```

The server then never asks; you find releases under
[GitHub Releases](https://github.com/Speicherstadt/kennwort/releases), where there is also an
Atom feed.

## How a release is made { #wie-ein-release-entsteht }

You start a release under **Actions → Bump version → Run workflow** with `patch`, `minor` or
`major` (release candidates with `preminor` and then `prerelease`). The workflow raises the version in
`package.json`, sets the tag `vX.Y.Z` with the deploy key and thereby starts
`.github/workflows/release.yml` (modeled on firsttris/workflows); server and extension read
their version from the same `package.json`:

1. CI runs in full once more; the tag must match the version in `package.json`.
2. The release's sequence number comes from the history of the commit (which is why the workflow fetches the
   whole history), and everything is built with it: the web app with `release.json` and `release.sig`,
   built twice and compared, the server for Linux x64 and arm64, the
   [command line](cli.md) for Linux, macOS and Windows, plus `SHA256SUMS`.
3. The image is built per platform on a runner of its own (arm64 natively) and goes to
   `ghcr.io/speicherstadt/kennwort`. Before that, the workflow builds the web app in the image and compares
   `release.json` and `release.sig` byte for byte with the release files. Each platform image
   gets a software bill of materials (SBOM) when it is built.
4. The platform images are joined into one manifest, which also goes to Docker Hub
   (`tristanteu/kennwort`). For its digest, the workflow issues a signed
   build provenance: [Verifying a release](#ein-release-pruefen).
5. The GitHub release gets all files and the notes since the last release.
6. After a final version (not a release candidate), a pull request raises the version that
   the examples install: in `docker/compose.yaml`, `docker/quadlet/kennwort.container` and
   `docker/kennwort.env.example`. A test keeps the three equal and never lets them run ahead of the version in
   `package.json`; the bump workflow does not raise them.

Until the real signing keys have been generated, the workflow signs the web app with the
test key, and the release says so. A human generates and keeps the keys; that is
a condition for version 1.0
([build list](https://github.com/Speicherstadt/kennwort/blob/main/BAULISTE.md), “Schritte für
Menschen”).

What this repository's workflows call is pinned: every action and every
reused workflow is given with its full commit, every image with its digest (the
base images and BuildKit, which builds the images), and `bun run lint` fails on a tag. Renovate
proposes newer versions; for the workflows it merges nothing itself. Inside the reused
workflows (Werkbank, `firsttris/workflows`) the actions are still given by tag.

## Verifying a release { #ein-release-pruefen }

Three things can be verified without trusting the server that Kennwort runs on.

**Where the image was built.** Releases after 0.2.0-rc.1 carry a signed build provenance
(SLSA, through GitHub's Artifact Attestations and Sigstore, without a long-lived key). It binds the
digest of the image to this repository, the workflow `release.yml` and the commit of the tag. With the
[GitHub CLI](https://cli.github.com/):

```sh
gh attestation verify oci://ghcr.io/speicherstadt/kennwort:1.2.3 --repo Speicherstadt/kennwort
```

With `--source-ref refs/tags/v1.2.3` the check additionally requires exactly this tag. The image
on Docker Hub has the same digest and passes the same check
(`oci://docker.io/tristanteu/kennwort:1.2.3`). The provenance says from what and where the image was
built, not that the source code is free of errors.

**What is in the image.** The software bill of materials (SBOM, SPDX) is stored as an attestation next to the image, per
platform: one document for the image itself and another for the build stage in which the server and
web app are made.

```sh
# the image
docker buildx imagetools inspect ghcr.io/speicherstadt/kennwort:1.2.3 \
  --format '{{ json (index .SBOM "linux/amd64").SPDX }}'
# the build stage
docker buildx imagetools inspect ghcr.io/speicherstadt/kennwort:1.2.3 \
  --format '{{ json (index .SBOM "linux/amd64").AdditionalSPDXs }}'
```

The SBOM is not signed individually; it belongs to the manifest whose digest the provenance
names. Which packages the server contains at runtime is stated authoritatively in `bun.lock` of the commit.

**That the web app comes from the source code.** The build is reproducible, anyone can
rebuild it and compare it with `release.json`:
[Rebuilding and comparing](sicherheitsdesign.md#nachbauen-und-vergleichen-k-408). You check the other
release files with `sha256sum -c SHA256SUMS`.
