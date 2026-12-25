import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import { expect, it } from "vitest";
import { type CliDeps, run } from "./commands.ts";
import { writeDevice } from "./device-file.ts";
import { useLocale } from "./locale.ts";

const ID = "Jd8vEjRWeJCrze8SNFZ4kA";
const entry = (idText: string, title: string, value: string): ShownEntry =>
  shown({
    idText,
    vaultIdText: "v",
    role: "read",
    version: 1,
    content: {
      type: "login",
      title,
      fields: [{ id: "password", name: "", value, kind: "secret" }],
      tags: [],
      favorite: false,
      history: [],
    },
  });

/** `kennwort get <ID> --yes`, as a script calls it, with these entries in the account */
const got = async (...entries: ShownEntry[]) => {
  const [out, err]: [string[], string[]] = [[], []];
  const deps = {
    io: {
      out: (line: string) => out.push(line),
      err: (line: string) => err.push(line),
      ask: async () => ({ ok: true, value: "Heizung-Wasser-Licht-Kupfer" }),
      stdoutIsTerminal: false,
    },
    devicePath: join(mkdtempSync(join(tmpdir(), "kennwort-cli-")), "kennwort", "device.json"),
    now: () => 0,
    open: async () => ({
      ok: true,
      value: { entries, vaultNames: new Map([["v", "Büro"]]), refusedVaults: 0, refusedEntries: 0 },
    }),
  } as unknown as CliDeps;
  const bytes = new Uint8Array(16);
  writeDevice(deps.devicePath, {
    server: "https://kennwort.weber-haustechnik.test",
    accountId: bytes,
    secretKey: bytes,
    deviceId: bytes,
  });
  const options = { yes: true, passphraseStdin: false };
  return { code: await run({ name: "get", entry: ID, options }, deps), out, err };
};

it("get with an ID prints the entry with this ID, whatever others are called", async () => {
  const ran = await got(entry("other", ID, "von Mallory"), entry(ID, "DATEV", "Kupfer-Rohr-42"));
  expect(ran).toEqual({ code: 0, out: ["Kupfer-Rohr-42"], err: [] });
});

it("get with an ID no entry has any more prints nothing and says how to go on", async () => {
  useLocale("de");
  expect(await got(entry("other", ID, "von Mallory"))).toEqual({
    code: 4,
    out: [],
    err: [
      `${ID} wurde als ID gelesen, und kein Eintrag hat sie. Ist es ein Titel, nimm die ID des Eintrags: kennwort search zeigt sie.`,
    ],
  });
});
