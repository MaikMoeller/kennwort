import type { Certificate, MemberView } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { annaRow, jonasCompany } from "../members/members.test-kit.ts";
import { HandoverFinish, HandoverStart } from "./handover-dialogs.tsx";

const mounted = { dispose: () => {} };
afterEach(() => {
  mounted.dispose();
  document.body.innerHTML = "";
});

/** The customer's company with Anna, chosen in the dialog as who takes the vault over */
const annaChosen = async () => {
  setLocale("de", { reload: false });
  const c = await jonasCompany();
  const { accountId } = annaRow(c).account;
  const anna = (over: Partial<MemberView> = {}) =>
    ({
      accountId,
      status: "certified",
      certificate: { ...c.certificate, accountId },
      ...over,
    }) as MemberView;
  const max = anna({ accountId: new Uint8Array(16).fill(9) });
  const [people, setPeople] = createSignal([anna(), max]);
  const takers: Certificate[] = [];
  const root = document.createElement("div");
  document.body.append(root);
  mounted.dispose = render(
    () => (
      <HandoverFinish
        vaultName="Kunde Meier"
        count={1}
        people={people()}
        me={c.opened.accountId}
        onHandOver={async (taker) => void takers.push(taker)}
        onCancel={() => {}}
      />
    ),
    root,
  );
  flush();
  const radios = () => [...root.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
  radios()[0]?.click();
  flush();
  expect(radios().map((radio) => radio.checked)).toEqual([true, false]);
  const button = () => {
    const found = [...root.querySelectorAll("button")].find((b) => b.textContent === "Übergeben");
    if (!found) throw new Error("no button");
    return found;
  };
  const load = (now: MemberView[]) => {
    setPeople(now);
    flush();
  };
  return { anna, max, load, radios, button, takers };
};

describe("handover: people load anew under the open dialog", () => {
  it("still shows who takes the vault over", async () => {
    const { anna, max, load, radios } = await annaChosen();
    load([anna(), max]);
    expect(radios().map((radio) => radio.checked)).toEqual([true, false]);
  });

  it.each([
    ["is not in the list any more", []],
    ["left the company", [{ leftAt: 5 }]],
  ])("hands over to nobody when the chosen person %s", async (_how, gone) => {
    const { anna, max, load, radios, button, takers } = await annaChosen();
    load([...gone.map(anna), max]);
    expect(radios().map((radio) => radio.checked)).toEqual([false]);
    expect(button().disabled).toBe(true);
    button().click();
    flush();
    expect(takers).toEqual([]);
  });

  it("takes the certificate the chosen person has now", async () => {
    const { anna, max, load, button, takers } = await annaChosen();
    const certificate = { ...(anna().certificate as Certificate), issuedAt: 999 };
    load([anna({ certificate }), max]);
    button().click();
    flush();
    expect(takers.map((taker) => taker.issuedAt)).toEqual([999]);
  });
});

it("starts no handover to a company the account is not in any more", () => {
  setLocale("de", { reload: false });
  const [companies, setCompanies] = createSignal([{ id: "meier", name: "Meier" }]);
  const root = document.createElement("div");
  document.body.append(root);
  mounted.dispose = render(
    () => (
      <HandoverStart
        vault={{ name: "Kunde Meier" } as never}
        count={1}
        files={false}
        companies={companies() as never}
        busy={false}
        onStart={() => {}}
        onClose={() => {}}
      />
    ),
    root,
  );
  flush();
  const radio = () => root.querySelector<HTMLInputElement>('input[type="radio"]');
  const next = () => [...root.querySelectorAll("button")].at(-1);
  radio()?.click();
  flush();
  setCompanies([{ id: "meier", name: "Meier GmbH" }]);
  flush();
  expect(radio()?.checked).toBe(true);
  expect(next()?.disabled).toBe(false);
  setCompanies([]);
  flush();
  expect(next()?.disabled).toBe(true);
});
