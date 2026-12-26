// #247, P-07: “Add device” loads the members too, to offer whom an owner may
// recover, and remembers their certificates like the members page
import { encodeBytes } from "@kennwort/core";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { annaRow, jonasCompany, ownerRow, server } from "../members/members.test-kit.ts";
import type { Navigation } from "../navigation.ts";
import { certifiedRow } from "../vaults/vaults.test-kit.ts";
import { type AddDeviceDeps, AddDevicePage } from "./add-device-page.tsx";

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

it("remembers the certificates of the members it offers", async () => {
  const c = await jonasCompany();
  flush();
  const anna = certifiedRow(c, annaRow(c).row);
  const api = {
    ...server(c, [ownerRow(c), anna]).api,
    server: "https://kennwort.weber-haustechnik.test",
  } as unknown as AddDeviceDeps;
  const root = document.createElement("div");
  document.body.append(root);
  const nav = { go: vi.fn() } as unknown as Navigation;
  dispose = render(() => <AddDevicePage nav={nav} session={c.session} api={api} />, root);
  flush();
  await vi.waitFor(() => {
    flush();
    expect(root.textContent).toContain("Anna");
  });
  expect(c.session.opened()?.state.certificates[encodeBytes(anna.id)]).toBe(1);
});
