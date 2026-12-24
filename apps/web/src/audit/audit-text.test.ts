import type { AuditAction } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { beforeEach, describe, expect, it } from "vitest";
import { BUERO, chainOf, idOf, ids, people, TECHNIK } from "./audit.test-kit.ts";
import { actionChoices, targetText } from "./audit-text.ts";

// #184: the target of each kind of event in words, or its ID where the device knows no name
const names = {
  me: () => ids.jonas,
  people: () => people,
  vaultName: (id: string) => (id === BUERO ? "Büro" : undefined),
};
const target = (action: AuditAction, subject: string, actor = ids.jonas) =>
  chainOf([{ action, subject, actor }]).map((event) => targetText(names, event))[0];

beforeEach(() => {
  setLocale("de", { reload: false });
});

describe("the target of an event", () => {
  it("is the person it is about, with their name marked if nobody signed it (#190)", () => {
    expect(target("member-certified", ids.anna)).toBe("Anna Bauer");
    expect(target("role-changed", ids.max)).toBe("Max (Name unbestätigt)");
    expect(target("recovery", `${ids.anna}/pairing`)).toBe("Anna Bauer");
    expect(target("oidc-enrolled", ids.anna, ids.anna)).toBe("");
  });

  it("is the vault, or the scope and format of an export", () => {
    expect(target("vault-created", BUERO)).toBe("Büro");
    expect(target("vault-deleted", TECHNIK)).toContain("Tresor ohne Zugriff");
    expect(target("export", `csv/vault:${BUERO}/${idOf(1)}`)).toBe("Büro · CSV");
    expect(target("export", `kdbx/all/${idOf(1)}`)).toBe("Alle Tresore · KDBX");
    expect(target("audit-export", `json/1/${idOf(1)}`)).toBe("1 Ereignis · JSON");
    expect(target("audit-export", `csv/1200/${idOf(1)}`)).toBe("1.200 Ereignisse · CSV");
  });

  it("is nothing where the subject says nothing more", () => {
    expect(target("signed-in", "session")).toBe("");
    expect(target("passphrase-changed", "account")).toBe("");
  });

  it("names the policy's version and the way of a lock", () => {
    expect(target("policy-changed", "3")).toBe("Fassung 3");
    expect(target("sign-in-locked", "recovery")).toBe("mit dem Wiederherstellungsschlüssel");
  });

  it("is the shortened subject where it is only an ID, or not what the action promises", () => {
    expect(target("link-created", idOf(9))).toBe(`${idOf(9).slice(0, 8)}…`);
    expect(target("export", "x/y")).toBe("x/y");
  });
});

it("offers every action in the filter, each with a text of its own", () => {
  const labels = actionChoices().map((choice) => choice.label);
  expect(labels.length).toBe(30);
  expect(new Set(labels).size).toBe(labels.length);
});
