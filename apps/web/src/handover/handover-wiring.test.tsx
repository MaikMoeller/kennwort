import { encodeBytes, type MemberView } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { createCompanies } from "../session/companies.ts";
import * as handing from "./handover.ts";
import { createHandover } from "./handover-wiring.tsx";

const mounted = { dispose: () => {} };
afterEach(() => {
  vi.restoreAllMocks();
  mounted.dispose();
  document.body.innerHTML = "";
});

const id = (n: number) => new Uint8Array(16).fill(n);
const person = (n: number) =>
  ({
    accountId: id(n),
    name: `P${n}`,
    role: "member",
    status: "certified",
    certificate: { accountId: id(n) },
  }) as unknown as MemberView;

/** The second half of a handover in the customer's company, where P2 and P3 may take the vault */
const finishing = () => {
  setLocale("de", { reload: false });
  const opened = () => ({ accountId: id(1) });
  const companies = createCompanies({} as never, { opened, home: opened } as never, {} as never);
  const nav = { go: vi.fn() };
  const store = { shown: () => ({ state: "ready", people: [person(1), person(2), person(3)] }) };
  const wiring = createHandover(
    { session: { companies, opened }, api: {}, nav, switcher: {} } as never,
    { store } as never,
  );
  companies.startHandover({ target: encodeBytes(id(1)), vaultName: "Heizung", writes: [] });
  flush();
  const root = document.createElement("div");
  document.body.append(root);
  mounted.dispose = render(() => wiring.finishDialog(), root);
  flush();
  const handOver = (row: number) => {
    root.querySelectorAll<HTMLInputElement>('input[type="radio"]')[row]?.click();
    flush();
    [...root.querySelectorAll("button")].find((b) => b.textContent === "Übergeben")?.click();
    flush();
  };
  return { root, companies, nav, handOver };
};

it("goes on with the filled vault once the first customer turned out to have left", async () => {
  const { root, companies, nav, handOver } = finishing();
  const run = vi
    .spyOn(handing, "runHandover")
    .mockResolvedValueOnce({ ok: false, step: "left", vaultIdText: "neu" })
    .mockResolvedValueOnce({ ok: true, value: { vaultIdText: "neu", written: 0 } });
  handOver(0);
  await vi.waitFor(() => {
    flush();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain("gehört noch dir");
  });
  handOver(1);
  await vi.waitFor(() => expect(nav.go).toHaveBeenCalledWith("/vaults/neu"));
  expect(run.mock.calls.map(([, handover]) => handover.filledIdText)).toEqual([undefined, "neu"]);
  flush();
  expect(companies.handover()).toBeUndefined();
});

it("does not go on with a vault whose entries are not all written", async () => {
  const { root, companies, handOver } = finishing();
  vi.spyOn(handing, "runHandover").mockResolvedValue({
    ok: false,
    step: "entries",
    vaultIdText: "neu",
  });
  handOver(0);
  await vi.waitFor(() => {
    flush();
    expect(root.querySelector('[role="alert"]')).not.toBeNull();
  });
  expect(companies.handover()?.filledIdText).toBeUndefined();
});
