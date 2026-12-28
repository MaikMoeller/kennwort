---
title: "Contributing to Kennwort: branches, checks, review"
description: >-
  How a contribution to Kennwort comes about: taking on a task, branches, titles and commits, working with AI agents,
  automatic checks, issues, accepting contributions and review.
---

# Contributing { #mitwirken }

**You don't have to program.** Reporting bugs, correcting the docs and testing new versions helps just as much. An [issue](#issues-schreiben) is enough. Please report vulnerabilities confidentially as described in [SECURITY.md](https://github.com/Speicherstadt/kennwort/blob/main/SECURITY.md), not as an issue.

Before every push, run the same checks as in CI; the commands are in the skill [`checks`](https://github.com/Speicherstadt/kennwort/blob/main/.agents/skills/checks/SKILL.md). Whatever was skipped belongs in the description of the pull request.

- One pull request, one topic; it carries only its own commits.
- **Cleaning up is part of it (boy scout rule):** Whatever you notice in the files you touch while working, such as a flaky test, a function that is too long or dead code, is improved in the same pull request and named in the description under “Aufgeräumt” (cleaned up). Behavior does not change in the process, and the tests show it; a flaky test is fixed at its cause, not weakened. Not beyond the files you touch.
- **Tests for what changes.** A bug fix starts with a test that fails (if the cause is unclear, skill `fehler-eingrenzen`). The expected value comes from a source that is independent of the code, such as an example from the standard or a case calculated by hand; a test that calculates it the same way as the code can never fail.
- **The docs in `docs/`** that describe the behavior, in the same pull request, short, for humans and only in English; steps for agents belong in a skill, internals of a script in its comments.
- **Changes to the look** with before and after screenshots in the description; the “before” pictures are taken before the first change.
- **Test levels:** Vitest next to the code, Playwright for what someone does (desktop and `@phone`, the extension in a real browser), test vectors for everything in `packages/crypto`.
- **The README** (only in English), when a feature that users see is added, changes or is removed.
- **Screenshots of the docs** after a change to the look: they run by themselves after the next release if something about the look has changed since the last pictures (web app, extension, `packages/ui`, `packages/client`, texts, the screenshot spec); if you need them earlier: **Actions → Update screenshots → Run workflow**. Then look at the new pictures.
- **Texts of the app** in German and English, language and code style as in [Development](entwicklung.md#konventionen).

## Taking something on { #etwas-uebernehmen }

If you want to help build, pick a task on the [board](https://github.com/orgs/Speicherstadt/projects/10):

1. **Pick:** a card from “Geplant” (planned), preferably near the top, because the order is the priority. Issues with the label `einstieg` (getting started) are a good way in. A proposal without an issue gets an issue first.
2. **Take on:** comment a line `/übernehmen` (take on) in the issue, ideally with a short plan below it. The workflow “Übernehmen” assigns the issue to you, moves the card to “In Arbeit” (in progress) and confirms it in the issue; you don't need write access for that. It declines, giving the reason, if the issue is already taken, has no card yet or is already implemented.
3. **Follow-up and release:** If for 14 days there is neither a pull request with `Refs` or `Umgesetzt` (implemented) nor a comment from you, the workflow asks in the issue; if nothing comes for seven days after that, it removes the assignment, and the card goes back to “Geplant”. If you want to stop, comment `/freigeben` (release).
4. **Build:** as described below, with `Umgesetzt #…` in the description and, before “Ready for review”, with the [self-check](#beitraege-annehmen).

## Branches, titles and commits { #branches }

- **Branch:** If you have write access, create the branch in the repository; everyone else does so in their fork. Nobody pushes directly to `main`, except to repair a red `main` ([Who merges what](#wer-mergt-was)). Before every push, check whether the branch's pull request is still open; if it is merged, start anew from `origin/main`.
- **Draft:** A pull request stays a draft as long as it is still being worked on. Collect commits and push them together; the whole organization shares the runners.
- **Title:** `Bereich: was sich ändert (#Issue)` (area: what changes, issue number), such as “Export: PDF mit Lesezeichen (#104)” (PDF with bookmarks); the number only if there is an issue, and every one from `Umgesetzt #…` belongs in it. The area is one to three words, capitalized, with no period at the end. Pull requests are merged by **squash**; the title becomes the commit on `main`.
- **Description:** On squash it becomes the message of the commit on `main` (repository setting: “Default to pull request title and description”). It therefore matches the current state until the merge: if a push changes what the pull request does or how it was checked, the description changes with it. It describes the result, not the way there.
- **Sections of the description**, where they apply: `## Aufgeräumt` (cleaned up; boy scout rule), `## Neue Abhängigkeiten` (new dependencies; per package: what for, why our own code is not enough, license, how many packages it brings along), `## Für das Release` (for the release; what someone needs to know or do when updating).
- **Issues in the description:** `Umgesetzt #…` if the pull request completes the issue, otherwise `Refs #…`. Several as a list: `Umgesetzt #12, #13`. Never `Closes` or `Fixes`: GitHub would close the issue at the merge already, but users only have it with the release.
- **Commits in the pull request:** ideally in the style of [Conventional Commits](https://www.conventionalcommits.org/en/), in English like the code ([Development](entwicklung.md#sprache); a recommendation, not a check).

### From issue to release { #vom-issue-zum-release }

The board moves the card along, never back: issue assigned or pull request with `Refs`/`Umgesetzt` opened → “In Arbeit”; merged with `Umgesetzt` → “Im nächsten Release” (in the next release); a finished version (not a release candidate) closes the issue with a link to the release → “Erledigt” (done). What the automation does not see is handled by the skill `board-pflegen`.

## With AI tools { #ki-werkzeuge }

Working with AI agents is explicitly fine, with any tool. For transparency it is marked: in the commit with `Co-Authored-By: <tool or model> <address>`, in the description with a line like “🤖 Generated with <tool>”. Whoever submits the pull request remains responsible for the content.

The rules for agents are in [`AGENTS.md`](https://github.com/Speicherstadt/kennwort/blob/main/AGENTS.md), the steps for recurring tasks in the skills under `.agents/skills/`. Most of them come from the [Werkbank](https://github.com/Speicherstadt/werkbank) (workbench) and are the same in all projects; changes to them belong there.

## Automatic checks of the rules { #automatische-pruefungen }

The workflow “PR-Regeln” (PR rules) from the Werkbank checks every pull request, drafts included, and writes the result as one comment that changes with every push. It is configured in `.github/werkbank.json`.

| Rule | Effect |
| --- | --- |
| Title `Bereich: was sich ändert`, `(#Issue)` for every issue from `Umgesetzt` | error |
| Issues with `Umgesetzt #…` or `Refs #…`, not `Closes` or `Fixes` | error |
| New dependency in a `package.json` | notice; without a reason under `## Neue Abhängigkeiten`, error |
| Skills: description at most 320 characters, body at most 1,500 words, every file under `references/` named; `AGENTS.md` names every skill | error |
| Code without a change in `docs/`, `fix` commit without a test | notice |
| Function above the limit new or grown, old large file grows noticeably, docs page too long | notice |
| Paths that are delicate in substance (`heikel`): merge only after the maintainer's “OK” | notice |
| Pull request from outside: bring a self-check and an independent review | notice |
| `bun run lint`: Biome, list of allowed runtime packages (`allowed-dependencies.json`), at most 400 lines per file, actions and workflows pinned by commit and images by digest, every text in both languages, no patterns from Solid 1.x | CI: error |
| Tests of the interface on Solid's dev build, every Solid diagnostic | CI: error |
| Reproducible build, start of the server, known vulnerabilities in packages (`bun audit`) | CI: error |
| Mutation tests with a threshold of 100% in `packages/crypto` and `packages/core` | every night; a red run is fixed first |

Before the push, `bun <werkbank>/werkzeug/pr-regeln/pruefen.ts --titel "…" --beschreibung <datei>` reports the same in under a second (skill `beitrag`).

### When a check objects { #wenn-eine-pruefung-anschlaegt }

For the title, issue references and dependencies, the message itself says what to do. A function that is new above the limit or has grown past it is split before the merge; a reason in the description is not enough there. For the other notices (code without docs, fix without a test, large file, long page): fix it, or the reason is in the description.

## Writing issues { #issues-schreiben }

An issue covers one topic and fits on one to two screens. Questions belong in the discussions, confirmed bugs and concrete requests in issues; those go on the board. Larger projects and issues from agents are divided into **Anlass** (reason), **Stand** (current state; checked on the current `main`, with links), **Vorschlag** (proposal; with limits), **Akzeptanzkriterien** (acceptance criteria; three to six checkable points as `- [ ]`) and **Bezug** (references; related issues, sources). Agents create issues only when instructed to; the steps are in the skill `issue-schreiben`.

Labels: the type (`fehler` bug, `wunsch` request, `frage` question, `technik` technology, `doku` docs) and `einstieg` for small, self-contained things. As the topic, `security` for everything that concerns security, and `oberfläche` (interface) for usability, layout and the phone view.

## Accepting contributions { #beitraege-annehmen }

Before a pull request goes into [review](#review), no matter whose it is, someone who did not write it answers four questions, each with evidence (place in the diff, sentence from the source, rule):

1. **Do we want this?** It fits the project, has an issue (otherwise the maintainer decides first), and the benefit is greater than the permanent burden of every setting, dependency and special case.
2. **Built according to the sources, and correct?** Every detail that a source decides (standard, format, reference implementation) is in a comment with its source. Whoever checks reads the source themselves and recalculates a typical case and an edge case against the tests.
3. **The simplest and best solution?** Every part of the diff serves an acceptance criterion or is cleaning up; no abstraction with a single user, no setting just in case. If a rebuild replaces a way of doing something, the old one goes, unless a named reason speaks against it. This is a finding only if a better way is named concretely.
4. **According to our rules?** This page and the conventions of the project.

**Self-check:** Contributors answer the four questions themselves before “Ready for review” (skill `beitrag-pruefen`), in a fresh agent or through someone else, and post the result as a comment. After that they also bring the independent review. For contributors without write access, we only start checking once both are there. The skill `prs-abarbeiten` works through all open pull requests one after the other.

## Review { #review }

Every pull request with code gets an independent **TDD review** (skill `tdd-review`) before the merge, every one with Markdown a **docs check** (skill `doku-pruefen`); if it has both, both run side by side.

**Project: the agent loop.** The maintainer can have an agent work through the issues they name, one after the other. These rules then hold:

- **One issue, one branch, one pull request**, criteria and tests before the code. The agent may sharpen a criterion, never drop one. If something fails three times, it says why in the issue, goes on with the next that does not depend on it, and comes back at the end.
- **Independent `tdd-review` only for security-relevant changes**, merged only without open findings; everything else goes without a review. Security-relevant are `packages/crypto`; sync, membership log, shares and signatures in `packages/core`; sign-in, sessions, access checks and the malicious test server in `apps/server`; unlocking, keys, passphrases, recovery and device pairing in every client, also links with a secret in the fragment; autofill, the content scripts and the storage of the extension; the signed update of the service worker; the CSP and the list of allowed packages. The paths under `heikel` in `.github/werkbank.json` help to find them; this list decides.
- **The loop does not merge.** It brings a pull request to green CI and leaves the merge to the people under [Who merges what](#wer-mergt-was); meanwhile it goes on with the next issue.
- **`packages/crypto` and `packages/core`:** test vectors and property tests in CI, mutation tests at 100% every night. A red nightly run is fixed first.

1. **Independent:** Whoever wrote the code does not review it. An agent that helped write it starts a new one without this history.
2. **Only with a red test:** Only a test that fails on the current state of the pull request is a finding. Style and names are not.
3. **Red → Green:** Test and fix as separate commits on the branch of the pull request. Do not weaken tests, do not rewrite contributors' commits.
4. **Green:** Targeted tests locally, the full suite in CI. Restart a job only for a recognized infrastructure failure, at most once.

### Rounds { #runden }

One; a second only if the first brought fixes to the code. At most four, and more only after a severe finding.

### Docs check { #doku-pruefung }

There is no red test for Markdown: a finding needs a quote and the evidence against it (code, source, another place). What is checked is whether it is correct, is short and has every rule in only one place.

### Who merges what { #wer-mergt-was }

| Change | Merged |
| --- | --- |
| Everything after review with green CI | by squash, by the maintainer or, with their consent, by a collaborator |
| Delicate in substance (`heikel` in `.github/werkbank.json`) | only after an “OK” from the maintainer to a short summary with its source |
| Without an issue, fundamental decision, rejection | the maintainer decides first |
| Release | only after an explicit “OK” from the maintainer (skill `release`) |
| Repair of a red `main` | directly on `main`, by the maintainer or on their instruction: only what makes the check green again, no test weakened |
| Red CI caused by the pull request, code without a TDD review, Markdown without a docs check (except in the [agent loop](#review)) | not |
