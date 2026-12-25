import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { useLocale } from "./locale.ts";
import { plain } from "./output.ts";
import {
  datev,
  entry,
  envFile,
  field,
  folder,
  PASSPHRASE,
  PASSWORD,
  PASSWORD_REF,
  PIN,
  program,
  running,
  typed,
} from "./run-program.test-kit.ts";

beforeEach(() => {
  useLocale("de");
});

describe("what the program of kennwort run gets", () => {
  it("is the values of several entries, from an env file and the inherited environment", async () => {
    const file = envFile(`DB_PASSWORD=${PASSWORD_REF}\nMODE=test\n`);
    const ran = await running(["--env-file", file, "--", "psql", "-h", "db"], {
      env: { ALARM_PIN: "kennwort://v-privat/e-alarm/PIN", LANG: "C" },
    });
    expect(ran.code).toBe(0);
    expect(ran.started).toEqual([
      {
        path: program,
        argv: ["psql", "-h", "db"],
        env: { PATH: folder, LANG: "C", MODE: "test", DB_PASSWORD: PASSWORD, ALARM_PIN: PIN },
      },
    ]);
  });

  it("follows the order inherited, first file, later file; what is replaced is not resolved", async () => {
    const first = envFile(`A=kennwort://weg/weg/weg\nB=${PASSWORD_REF}\n`);
    const ran = await running(["--env-file", first, "--env-file", envFile("A=2"), "--", "psql"], {
      env: { A: "0", B: "0", C: "0" },
    });
    expect(ran.started[0]?.env).toEqual({ PATH: folder, A: "2", B: PASSWORD, C: "0" });
  });

  it("replaces only a value that is a reference as a whole, and no argument", async () => {
    const inside = `postgres://x:${PASSWORD_REF}@db`;
    const ran = await running(["--", "psql", PASSWORD_REF], {
      env: { URL: inside, B: PASSWORD_REF },
    });
    expect(ran.started[0]?.env.URL).toBe(inside);
    expect(ran.started[0]?.argv).toEqual(["psql", PASSWORD_REF]);
  });

  it("is the one-time code of the moment it starts, not of the question", async () => {
    const times = [0, 59_000];
    const ran = await running(["--", "psql"], {
      env: { CODE: "kennwort://Büro/DATEV/totp" },
      overrides: { now: () => times.shift() ?? 59_000 },
    });
    // 282760 at 0 s; from the second window on it is another one
    expect(ran.started[0]?.env.CODE).toMatch(/^\d{6}$/);
    expect(ran.started[0]?.env.CODE).not.toBe("282760");
    expect(ran.shown).not.toContain("JBSWY3DPEHPK3PXP");
  });

  it("keeps line breaks of a value: a private key has them", async () => {
    const key = "-----BEGIN KEY-----\nabc\n-----END KEY-----\n";
    const ssh = entry("e-ssh", "SSH", "v-buero", [field("key", "secret", key)]);
    const ran = await running(["--", "psql"], {
      env: { KEY: "kennwort://Büro/SSH/key" },
      entries: [ssh],
    });
    expect(ran.started[0]?.env.KEY).toBe(key);
  });
});

describe("the question of kennwort run", () => {
  it("shows program, variables, fields and the references with IDs, never a value", async () => {
    const ran = await running(["--", "psql"], { env: { DB_PASSWORD: PASSWORD_REF } });
    expect(ran.err).toEqual([
      `${program} bekommt aus Kennwort (Werte: 1):`,
      "  DB_PASSWORD: „Passwort“ von „DATEV“ in „Büro“",
      "    kennwort://v-buero/e-datev/password",
    ]);
    expect(ran.prompts).toEqual(["Passphrase: ", "Starten? [j/N] "]);
    expect(ran.shown).not.toContain(PASSWORD);
  });

  it("shows the arguments too, cleaned and cut: sh alone says nothing", async () => {
    const env = { DB_PASSWORD: PASSWORD_REF };
    const ran = await running(["--", "psql", "-c", "select 'a b'\x1b[2K", ""], { env });
    expect(ran.err[0]).toBe(
      `${program} -c 'select '\\''a b'\\''�[2K' '' bekommt aus Kennwort (Werte: 1):`,
    );
    const long = await running(["--", "psql", "x".repeat(5000)], { env });
    expect(long.err[0]).toContain("xxx… bekommt aus Kennwort");
    expect(long.err[0]?.length).toBeLessThan(program.length + 400);
  });

  it("is not pushed off the screen by the field ID another member's client wrote", async () => {
    const fields = [field("ü".repeat(20_000), "secret", "w", "Kurz")];
    const ran = await running(["--", "psql"], {
      env: { A: "kennwort://Büro/Lang/Kurz" },
      entries: [entry("e-lang", "Lang", "v-buero", fields)],
    });
    expect(ran.err).toHaveLength(3);
    expect(ran.err[2]?.length).toBeLessThan(300);
  });

  it.each(["\u200e", "\u200f", "\u061c"])("shows the direction mark %j as U+FFFD", (mark) => {
    expect(plain(`a${mark}b`)).toBe("a�b");
  });

  it.each(["", "n", "nein"])("starts nothing on the answer %j", async (answer) => {
    const ran = await running(["--", "psql"], {
      env: { DB_PASSWORD: PASSWORD_REF },
      answers: [typed(PASSPHRASE), typed(answer)],
    });
    expect(ran.code).toBe(3);
    expect(ran.started).toEqual([]);
    expect(ran.err.at(-1)).toBe("Nicht bestätigt, nichts gestartet.");
  });

  it("starts nothing without a terminal to confirm on", async () => {
    const ran = await running(["--", "psql"], {
      env: { DB_PASSWORD: PASSWORD_REF },
      answers: [typed(PASSPHRASE)],
    });
    expect(ran.code).toBe(1);
    expect(ran.started).toEqual([]);
  });

  it("is skipped by --yes, the overview is not", async () => {
    const ran = await running(["--yes", "--", "psql"], { env: { DB_PASSWORD: PASSWORD_REF } });
    expect(ran.prompts).toEqual(["Passphrase: "]);
    expect(ran.started).toHaveLength(1);
    expect(ran.shown).toContain("kennwort://v-buero/e-datev/password");
  });

  it("cannot be steered by the names another member gave", async () => {
    const title = `DATEV\x1b[2K\u202e\u2028${" ".repeat(200)}A: „harmlos“${"x".repeat(500)}`;
    const ran = await running(["--", "psql"], {
      env: { DB_PASSWORD: "kennwort://Büro/e-datev/password" },
      entries: [{ ...datev, title }],
    });
    expect(ran.err).toHaveLength(3);
    expect(ran.err[1]).toContain("DATEV�[2K�� A: „harmlos“xxx");
    expect(ran.err[1]?.length).toBeLessThan(120);
  });
});

describe("a reference with IDs", () => {
  const VAULT = "q83vEjRWeJCrze8SNFZ4kA";
  const ENTRY = "Jd8vEjRWeJCrze8SNFZ4kA";
  const env = { DB: `kennwort://${VAULT}/${ENTRY}/password` };
  const secret = (value: string) => [field("password", "secret", value)];

  it("leads to the entry with this ID", async () => {
    const ran = await running(["--yes", "--", "psql"], {
      env,
      entries: [entry(ENTRY, "Kundendatenbank", VAULT, secret(PASSWORD))],
      vaultNames: new Map([[VAULT, "Büro"]]),
    });
    expect(ran.started[0]?.env.DB).toBe(PASSWORD);
  });

  // Access to the real one is gone, and Mallory has named something of their own like its ID
  it.each([
    ["a vault and entry", "v-mallory", VAULT],
    ["an entry of the vault", VAULT, "Büro"],
  ])("never leads to %s that is only named like it", async (_what, vault, name) => {
    const ran = await running(["--yes", "--", "psql"], {
      env,
      entries: [entry("e-mallory", ENTRY, vault, secret("von Mallory"))],
      vaultNames: new Map([[vault, name]]),
    });
    expect(ran.code).toBe(4);
    expect(ran.started).toEqual([]);
  });
});

describe("a name that is written like an ID", () => {
  // 22 letters, the last one g: counts as an ID, though Anna meant the title or the name
  const NAME = "Heizungsanlagenwartung";

  it.each([
    [
      `kennwort://Büro/${NAME}/password`,
      "kein Eintrag hat sie. Ist es ein Titel, nimm die ID des Eintrags: kennwort search",
    ],
    [
      `kennwort://${NAME}/DATEV/password`,
      "kein Tresor hat sie. Ist es ein Name, nimm die ID des Tresors",
    ],
  ])("is explained when nothing has this ID: %s", async (reference, help) => {
    const ran = await running(["--yes", "--", "psql"], {
      env: { A: reference },
      entries: [{ ...datev, title: NAME }],
      vaultNames: new Map([
        ["v-buero", "Büro"],
        ["v-x", NAME],
      ]),
    });
    expect(ran.code).toBe(4);
    expect(ran.started).toEqual([]);
    expect(ran.err.slice(1)).toEqual([expect.stringContaining(`${NAME} wurde als ID gelesen`)]);
    expect(ran.err[1]).toContain(help);
  });
});

describe("kennwort run starts nothing", () => {
  it.each([
    [
      "kennwort://Werkstatt/DATEV/password",
      "Kein Tresor mit dieser ID oder diesem Namen: Werkstatt",
    ],
    ["kennwort://Büro/DAT/password", "Kein Eintrag mit dieser ID oder diesem Titel: DAT."],
    // In another vault: the vault of the reference counts
    ["kennwort://Privat/DATEV/password", "Kein Eintrag mit dieser ID oder diesem Titel: DATEV."],
    ["kennwort://Büro/DATEV/pin", "Der Eintrag hat kein solches Feld: pin."],
    ["kennwort://Büro/DATEV/attachment:Zm9v", "Der Eintrag hat kein solches Feld: attachment"],
    ["kennwort://Büro/DATEV/leer", "Das Feld ist leer."],
  ])("when %s leads nowhere", async (reference, message) => {
    const ran = await running(["--yes", "--", "psql"], { env: { A: PASSWORD_REF, B: reference } });
    expect(ran.code).toBe(4);
    expect(ran.started).toEqual([]);
    expect(ran.err[0]).toBe("B: der Verweis lässt sich nicht auflösen, nichts gestartet.");
    expect(ran.err[1]).toContain(message);
    expect(ran.shown).not.toContain(PASSWORD);
  });

  it("when two entries of the vault share the title", async () => {
    const ran = await running(["--yes", "--", "psql"], {
      env: { A: PASSWORD_REF },
      entries: [datev, { ...datev, id: "e-datev-2" }],
    });
    expect(ran.code).toBe(4);
    expect(ran.started).toEqual([]);
    expect(ran.shown).toContain("e-datev-2\tDATEV\tBüro");
  });

  it("when a value holds NUL, and does not show it", async () => {
    const bad = entry("e-bad", "Kaputt", "v-buero", [field("password", "secret", "geh\0eim")]);
    const ran = await running(["--yes", "--", "psql"], {
      env: { A: "kennwort://Büro/Kaputt/password" },
      entries: [bad],
    });
    expect(ran.code).toBe(1);
    expect(ran.started).toEqual([]);
    expect(ran.shown).not.toMatch(/geh|eim/);
  });

  it.each(["LD_PRELOAD", "NODE_OPTIONS", "PATH", "BASH_ENV"])(
    "when a reference would fill %s, and asks for no passphrase",
    async (name) => {
      const ran = await running([
        "--yes",
        "--env-file",
        envFile(`${name}=${PASSWORD_REF}`),
        "--",
        program,
      ]);
      expect(ran.code).toBe(2);
      expect(ran.started).toEqual([]);
      expect(ran.prompts).toEqual([]);
      expect(ran.err.join()).toContain(name);
    },
  );

  it("when a reference is written wrongly, and names only the variable", async () => {
    const ran = await running(["--", "psql"], { env: { A: "kennwort://Büro/geheim" } });
    expect(ran.code).toBe(2);
    expect(ran.prompts).toEqual([]);
    expect(ran.shown).toContain("A: ");
    expect(ran.shown).not.toContain("geheim");
  });

  it("when an env file is missing or wrong, and shows no line of it", async () => {
    const wrong = envFile("A=1\nPasswort geheim\n");
    const ran = await running(["--env-file", wrong, "--", "psql"], { env: { B: PASSWORD_REF } });
    expect(ran.code).toBe(2);
    expect(ran.prompts).toEqual([]);
    expect(ran.shown).toContain(`${wrong}, Zeile 2`);
    expect(ran.shown).not.toContain("geheim");
    const none = await running(["--env-file", "none.env", "--", "psql"]);
    expect(none.code).toBe(2);
    expect(none.shown).toContain("none.env");
  });

  it("when there is no reference at all", async () => {
    const ran = await running(["--", "psql"], { env: { A: "1" } });
    expect(ran.code).toBe(2);
    expect(ran.prompts).toEqual([]);
    expect(ran.started).toEqual([]);
  });

  it("when the program is not there (127) or cannot be run (126), before any passphrase", async () => {
    writeFileSync(join(folder, "notes"), "", { mode: 0o644 });
    for (const [name, code] of [
      ["gibtsnicht", 127],
      ["notes", 126],
    ] as const) {
      const ran = await running(["--", name], { env: { A: PASSWORD_REF } });
      expect(ran.code).toBe(code);
      expect(ran.prompts).toEqual([]);
      expect(ran.shown).toContain(name);
    }
  });

  it("when the system refuses the program after all (126), without a value in the message", async () => {
    const ran = await running(["--yes", "--", "psql"], {
      env: { A: PASSWORD_REF },
      overrides: {
        host: {
          env: { PATH: folder, A: PASSWORD_REF },
          cwd: folder,
          uid: process.getuid?.() ?? 0,
          replace: async () => "ENOEXEC",
        },
      },
    });
    expect(ran.code).toBe(126);
    expect(ran.err.at(-1)).toContain("ENOEXEC");
    expect(ran.shown).not.toContain(PASSWORD);
  });

  it("on Windows, which cannot replace a process", async () => {
    const ran = await running(["--yes", "--", "psql"], {
      env: { A: PASSWORD_REF },
      overrides: {
        connection: {
          send: fetch,
          platform: "win32",
          kept: { read: () => undefined, keep: () => true },
        },
      },
    });
    expect(ran.code).toBe(1);
    expect(ran.prompts).toEqual([]);
    expect(ran.started).toEqual([]);
  });
});
