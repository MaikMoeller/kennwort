import { describe, expect, it } from "vitest";
import { openKdbx } from "./kdbx.ts";
import { filesOf } from "./test/helpers.ts";
import { buildKdbx, concat, field, INNER } from "./test/kdbx.ts";

// #195: the binaries of the inner header (Kdbx4Writer::writeAttachments: a byte of flags, then the
// file) and the entries that name them by their place (KdbxXmlWriter: `<Value Ref="0"/>`)
const text = (value: string) => new TextEncoder().encode(value);
const binary = (value: string, flags = 1) => field(3, concat(Uint8Array.of(flags), text(value)));
const named = (name: string, ref: string) =>
  `<Binary><Key>${name}</Key><Value Ref="${ref}"/></Binary>`;
const database = (binaries: Uint8Array[], ...entries: string[]) =>
  buildKdbx({
    inner: concat(...binaries, INNER),
    xml: (protect) =>
      `<KeePassFile><Root><Group>${entries
        .map(
          (files, i) =>
            `<Entry><String><Key>Title</Key><Value>${i}</Value></String>` +
            `<String><Key>Password</Key><Value Protected="True">${protect(`p${i}`)}</Value></String>${files}</Entry>`,
        )
        .join("")}</Group></Root></KeePassFile>`,
  });
const open = (binaries: Uint8Array[], ...entries: string[]) =>
  openKdbx(database(binaries, ...entries).bytes, { password: "Weber" });

describe("attached files in KDBX 4 (#195)", () => {
  it("go to the entries that name them, one file to several of them too", async () => {
    const result = await open(
      [binary("Vertrag"), binary("Portliste", 0), binary("")],
      named("a.pdf", "1") + named("b.pdf", "0"),
      named("c.pdf", "1") + named("leer", "2"),
    );
    expect(await filesOf(result)).toEqual([
      ["a.pdf", "Portliste"],
      ["b.pdf", "Vertrag"],
      ["c.pdf", "Portliste"],
      ["leer", ""],
    ]);
    // They take nothing from the stream that hides the passwords
    expect(result.ok && result.value.map((e) => e.content.fields[0]?.value)).toEqual(["p0", "p1"]);
  });

  it("are named without one when their number leads nowhere", async () => {
    const refs = ["1", "-1", "00", "0x0", "", " 0", "constructor"];
    const result = await open(
      [binary("Vertrag")],
      refs.map((ref) => named(`f${ref}`, ref)).join(""),
    );
    expect(await filesOf(result)).toEqual(refs.map((ref) => [`f${ref}`, "(not-in-export)"]));
  });

  it("stay out when only an earlier version of an entry names them, or none", async () => {
    const history = `<History><Entry>${named("alt.pdf", "0")}</Entry></History>`;
    const result = await open([binary("alt"), binary("niemandes")], history);
    expect(await filesOf(result)).toEqual([]);
    expect(result.ok && result.files?.unplaced).toEqual([]);
  });

  it("come as copies, and are gone from memory once the import is through", async () => {
    const result = await open([binary("Vertrag")], named("a.pdf", "0"));
    const file = result.ok ? result.value[0]?.content.fields[1] : undefined;
    if (!result.ok || !file) throw new Error("no file");
    const first = await result.files?.read(file);
    first?.fill(1);
    expect(await result.files?.read(file)).toEqual(text("Vertrag"));
    result.files?.wipe();
    expect(await result.files?.read(file)).toEqual(new Uint8Array(7));
  });

  it("do not slow down an entry that names one of them a hundred thousand times", async () => {
    const result = await open([binary("x")], named("a", "0").repeat(100_000));
    const files = await filesOf(result);
    expect(files.filter(([, value]) => value === "x")).toHaveLength(10_000);
    expect(files.at(-1)).toEqual(["a", "(too-many)"]);
  }, 20_000);
});
