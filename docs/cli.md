---
title: Command line
description: >-
  kennwort, Kennwort's command line: connect a computer to your account, search entries by
  title, username and address, and print a password or a one-time code only after
  confirmation; unlocking happens per command, nothing stays unlocked.
---

# Command line { #kommandozeile }

`kennwort` brings Kennwort to the terminal: connect a computer to your account, search entries
and print one field of an entry, for you at the terminal or for a script. It unlocks with
the same code as the web app and extension (`packages/client`) and checks everything the server
delivers in the same way: the log of every vault under the company key, every entry against
entry, vault and version. What fails the check it does not show, and it warns on stderr.

## Building { #bauen }

```sh
bun run --cwd apps/cli build      # dist/kennwort, one file without dependencies
```

`bun run build` builds it along with all other parts. The file is a program built with
`bun build --compile` for the system it was built on.

## Commands { #befehle }

| Command | What it does |
| --- | --- |
| `kennwort login` | Connects this computer to your account: server, account ID, Secret Key and passphrase. Only once signing in, unlocking and the check succeed does the computer remember the account |
| `kennwort search <query>` | Searches by title, username and address and prints title, username, address, vault and ID for each match, separated by tabs |
| `kennwort get <entry>` | Prints one field of an entry, only after you confirmed at the terminal with `y` (or with `--yes`) |
| `kennwort unlock` | Checks passphrase and server and says how many vaults and entries there are; afterwards nothing stays unlocked |
| `kennwort lock` | Has nothing to do, because nothing stays unlocked between two commands; for scripts that call it |
| `kennwort logout` | The computer forgets the account |
| `kennwort --help` | Shows all commands and options |

`get` takes an entry only by its ID (from `search`) or its whole title, ignoring
upper and lower case and accents, and never guesses from a part. What is written like an ID (22 characters)
counts only as an ID, never as a title. If two entries have the same name,
`get` names both with their ID.

### Options { #optionen }

| Option | Command | Meaning |
| --- | --- | --- |
| `--server <URL>` | `login` | Address of the server, otherwise `login` asks for it. Only `https://`, `http://` only for `localhost` |
| `--account <ID>` | `login` | Account ID from the recovery kit, otherwise `login` asks for it |
| `--field <field>` | `get` | Which field, by its ID (`password`, `username`, `website`, `totp`, …) or its name; without the option the password, otherwise the first secret field |
| `-y`, `--yes` | `get` | Print without asking, for scripts |
| `--passphrase-stdin` | `login`, `unlock`, `search`, `get` | The passphrase from the first line of stdin instead of from the terminal; if stdin is itself the terminal, `kennwort` still asks without echo |

For a field with one-time codes (TOTP), `get` prints the current code, never the key.

### Exit codes { #ruckgabewerte }

| Value | Meaning |
| --- | --- |
| 0 | done |
| 1 | error: wrong passphrase, server does not answer, check failed, no account connected, no terminal |
| 2 | wrong usage: unknown command, unknown option, missing argument |
| 3 | not confirmed or cancelled (Ctrl-C) |
| 4 | not found: no matches, no such entry, two with the same title, no such field |

## Example { #beispiel }

```console
$ kennwort login --server https://kennwort.weber-haustechnik.de
Account ID: 3q2-7wAAAAAAAAAAAAAAAA
Secret Key:
Passphrase:
Signed in at https://kennwort.weber-haustechnik.de. Vaults: 2, entries: 41.

$ kennwort search datev
Passphrase:
DATEV Unternehmen online	jonas@weber-haustechnik.de	https://www.datev.de	Office	Jd8…

$ kennwort get "DATEV Unternehmen online"
Passphrase:
Print “Password” of “DATEV Unternehmen online”? [y/N] y
…
```

## Language { #sprache }

The texts are those of the app (German and English). The language comes from `LC_ALL`, `LC_MESSAGES`
or `LANG`, in this order: German where it starts with `de`, otherwise English.

## Security { #sicherheit }

**Unlocking happens per command.** Every command that reads the vault asks for the passphrase,
signs in, unlocks, loads and checks, and at the end it signs the session out at the server again
and overwrites the account key in memory. There is no agent and no file with
an unlocked key, which is why `lock` has nothing to do. The reason is in the
[project plan](plan.md#entscheidungen) under “CLI unlocks per command”.

**On disk** there is only what the web app also keeps on the device: server, account ID,
Secret Key and a random device ID in `$XDG_CONFIG_HOME/kennwort/device.json` (otherwise
`~/.config/kennwort/device.json`), as the web app keeps them in the browser's local storage, and
next to it in `state.json` the account state the computer last saw, encrypted under the
account key as in the web app's offline copy. Every command merges it with the
server's state, so that a server replaying an older state does not throw the check
back behind what this computer has already checked (such as how far each
vault's log reached). The folder has mode 0700, the files 0600; if anyone else may
read `device.json`, `kennwort` refuses it, as ssh does with such a private key. Without the
passphrase, none of this unlocks the account. `logout` deletes both files.

**Only to your own server.** `kennwort` sends requests only to the address from `login` and
follows no redirect: if the server redirects to another host, the command stops instead of
repeating the request there. The same applies to the browser extension.

**Passphrase and Secret Key** come from the terminal, without the terminal showing them, never from
an argument (which everyone on the computer sees in the process list and which ends up in the shell
history) and never from an environment variable. For scripts, `--passphrase-stdin` reads the
passphrase from stdin, for example from a secret store:

```sh
secret-tool lookup service kennwort | kennwort get "Office Wi-Fi" --passphrase-stdin --yes
```

**Reading by confirmation.** Only `get` prints a secret, and only after a `y` (or `yes`; in German
also `j` or `ja`) that someone types at the terminal, or with `--yes`. Without a terminal and
without `--yes` it prints nothing; a pipe can never confirm. Questions and messages go to stderr;
stdout holds only what you asked for.

**Search without secrets.** `search` reads only titles, usernames and addresses, not even the
notes that the app's search reads: the terminal keeps what it printed, and the search
ends up in the shell history.

**Control characters** in titles, usernames and addresses are shown by `kennwort` as `�`: an entry
written by another member could otherwise control the terminal with escape sequences. `get` prints a
secret unchanged into a pipe or file, and to the terminal without control characters
(line breaks and tabs stay).

**No secrets in messages.** Error messages name options only up to the `=`, fields only by
their ID and entries only by title and ID, never a passphrase or a value.
