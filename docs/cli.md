---
title: Command line
description: >-
  kennwort, Kennwort's command line: connect a computer to your account, search entries by
  title, username and address, print a password or a one-time code only after
  confirmation, and start programs with secrets in their environment; unlocking happens per
  command, nothing stays unlocked.
---

# Command line { #kommandozeile }

`kennwort` brings Kennwort to the terminal: connect a computer to your account, search entries,
print one field of an entry, for you at the terminal or for a script, or start a program with
fields in its environment. It unlocks with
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
| `kennwort run -- <command>` | Starts a program whose environment variables hold fields of your entries, only after confirmation ([below](#run)) |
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
| `--env-file <file>` | `run` | Variables for the program, see [Env files](#env-dateien); may be given several times |
| `-y`, `--yes` | `get`, `run` | Print or start without asking, for scripts |
| `--passphrase-stdin` | `login`, `unlock`, `search`, `get`, `run` | The passphrase from the first line of stdin instead of from the terminal; if stdin is itself the terminal, `kennwort` still asks without echo |

For a field with one-time codes (TOTP), `get` prints the current code, never the key.

### Exit codes { #ruckgabewerte }

| Value | Meaning |
| --- | --- |
| 0 | done |
| 1 | error: wrong passphrase, server does not answer, check failed, no account connected, no terminal; for `run` also a value with a NUL character, and Windows |
| 2 | wrong usage: unknown command, unknown option, missing argument; for `run` also no program after `--`, an env file that is missing, wrongly written, someone else's or writable for others, no reference at all or a wrongly written one, a reference in a [variable that programs run as code](#run-schutz) |
| 3 | not confirmed or cancelled (Ctrl-C) |
| 4 | not found: no matches, no such entry, two with the same title, no such field; for `run` also no such vault, two vaults or fields with the same name and an empty field |
| 126 | `run`: the program is there but cannot be executed |
| 127 | `run`: no such program |

Once `run` has started the program, the exit code is the program's own. It can be any of these values
too; a message of `kennwort` on stderr tells them apart.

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

## Starting programs with secrets { #run }

Instead of a password in plain text, a file or a variable holds a reference to a field. `kennwort run`
fetches the values and starts the program with them:

```console
$ cat app.env
PGHOST=db.weber-haustechnik.de
PGPASSWORD="kennwort://Office/Customer database/password"

$ kennwort run --env-file app.env -- psql -U anna customers
Passphrase:
/usr/bin/psql -U anna customers gets from Kennwort (values: 1):
  PGPASSWORD: “Password” of “Customer database” in “Office”
    kennwort://q83…/Jd8…/password
Start it? [y/N] y
```

Before `--` come only options of `kennwort`, after it the program and its arguments. It starts without
a shell: for variables or pipes in the command, start one yourself with single quotes, such as
`-- sh -c 'curl -u "anna:$TOKEN" …'`. References among the arguments are not replaced, because
everyone on the computer can read arguments in the process list. The overview before the question shows the program with its
full path and its arguments, cut after 300 characters; a secret you type there yourself ends up in it too.

### References { #verweise }

`kennwort://<vault>/<entry>/<field>` names each part by its ID or its whole name, as with `get`. In a
name, write `/` as `%2F` and `%` as `%25`; you may percent-encode other characters. A field with
one-time codes gives the code of the moment the program starts. Attached files are not fields.

A variable is replaced only if its whole value is a reference. If one is written wrongly, leads
nowhere or fits two vaults, entries or fields, nothing starts. If there is no reference at all, `run` stops too.

**Prefer IDs.** Whoever may edit an entry or manage a vault can rename it and give its name to another
one; a reference by name then leads there. The overview before the question shows every
reference with IDs, ready to copy. With `--yes`, use only IDs. A vault or entry part written like an ID
(22 characters) counts only as an ID, never as a name: if you lose access or the entry is deleted, nothing starts. The ID of an entry is in the output of `search`,
that of a vault in its address in the web app (`/vaults/<ID>`).

The names of the usual fields depend on the [language](#sprache): `Password` in English is `Passwort` in
German. Their IDs (`password`, `username`, `totp`, …) are the same everywhere.

### Env files { #env-dateien }

- One `NAME=value` per line, in UTF-8. The name consists of letters, digits and `_`, does not start with a digit and is
  followed directly by `=`.
- Empty lines and lines starting with `#` do not count. After a value there is no comment: `#` belongs to the value.
- Spaces around the value are dropped, then one pair of `"…"` or `'…'` around the whole value.
- Everything else is taken literally: no variables (`$HOME`), no commands, no escapes such as `\n`, no
  values over several lines, no `export`.

Order: the program gets the environment `kennwort` was started in; a file replaces variables of the same
name, a later file those of an earlier one, a later line those of an earlier one. A reference that was replaced is not
looked up.

The file must belong to you or root, and only its owner may write it (`chmod go-w`), as with the
configuration of ssh: whoever writes it decides what the program gets.

### What the program gets { #programm }

- **stdin, stdout, stderr and the terminal** directly. With `--passphrase-stdin`, `kennwort` reads exactly the first line; the
  program reads everything after it. What you type before the question is answered may be lost.
- **Signals and exit code** without a detour, because the program takes the place of `kennwort`: it has the same process ID,
  and `kennwort` is gone. If a signal ends it, your shell reports 128 plus its number, such as 143 for SIGTERM.
- **No further open files:** descriptors from 3 on are closed, so `<(…)` of the shell does not work as an argument; use a file, or
  start the shell itself through `run`.
- **Text in UTF-8:** bytes that are not UTF-8, in arguments or in the inherited environment, arrive as `�`.
- **A higher limit for open files:** the soft limit (`ulimit -Sn`) is raised to the hard one.
- **Values as they are stored**, including line breaks. A value with a NUL character stops the command,
  because no variable can hold it.

On Windows, `run` does not work: a program cannot take another one's place there. In WSL, use `kennwort` for Linux.

### What this protects and what not { #run-schutz }

It protects against secrets in plain text in files, in the shell history and in the process list. The session is signed out and the memory
with your passphrase and keys discarded before the program starts.

It does not protect against the program itself. **The program, everything it starts and every other process of the same
user can read the values** as long as it runs, on Linux for example in `/proc/<pid>/environ`. The
program can also print or log them; `kennwort` does not mask its output.

Variables whose content programs run as code, such as `PATH`, `LD_PRELOAD`, `NODE_OPTIONS`, `BASH_ENV` or
`GIT_SSH_COMMAND`, may not hold a reference: otherwise whoever may edit the entry could run
something on your computer. The [list](https://github.com/Speicherstadt/kennwort/blob/main/apps/cli/src/code-variables.ts)
cannot be complete. Do not refer to an entry others may edit where a program expects a command, an
option or an address that you want to decide yourself.

With `--yes`, nobody looks at the overview: whoever may change the env file, for example in a shared
repository, then decides which of your fields the program gets.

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

**Reading by confirmation.** Only `get` prints a secret and only `run` hands some to a program, both only after a `y` (or `yes`; in German
also `j` or `ja`) that someone types at the terminal, or with `--yes`. Without a terminal and
without `--yes` nothing is printed or started; a pipe can never confirm. Questions and messages go to stderr;
stdout holds only what you asked for.

**Search without secrets.** `search` reads only titles, usernames and addresses, not even the
notes that the app's search reads: the terminal keeps what it printed, and the search
ends up in the shell history.

**Control characters** and those that reverse the reading direction are shown by `kennwort` in titles, usernames and addresses as `�`: an entry
written by another member could otherwise control the terminal with escape sequences. `get` prints a
secret unchanged into a pipe or file, and to the terminal without control characters
(line breaks and tabs stay).

**No secrets in messages.** Error messages name options only up to the `=`, fields only by
their ID, entries only by title and ID and env files only by path and line number, never a passphrase or a value.
