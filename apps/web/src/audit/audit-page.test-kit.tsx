// Opening the page „Protokoll“ (#184) in a test, and what a person sees and does there
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, vi } from "vitest";
import { BUERO, type Step } from "./audit.test-kit.ts";
import { AuditPage, type AuditPageDeps } from "./audit-page.tsx";

const mounted = { dispose: () => {} };
/** Leaves the page, as a lock or another route does */
export const leave = () => {
  mounted.dispose();
  mounted.dispose = () => {};
  document.body.innerHTML = "";
};
afterEach(leave);

export const until = async (done: () => boolean) => {
  const settled = () => {
    flush();
    return done();
  };
  await vi.waitUntil(settled, { timeout: 5_000, interval: 5 });
};
const busy = (root: ParentNode) => root.querySelector("[data-loading]") !== null;
export const show = async (deps: AuditPageDeps) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  mounted.dispose = render(() => <AuditPage deps={deps} />, root);
  flush();
  await until(() => !busy(root));
  return root;
};
export const rows = (root: ParentNode) =>
  [...root.querySelectorAll<HTMLElement>("[data-seq]")].map((row) => Number(row.dataset.seq));
export const rowText = (root: ParentNode, seq: number) =>
  root.querySelector(`[data-seq="${seq}"]`)?.textContent ?? "";
export const status = (root: ParentNode) => root.querySelector("[data-chain]")?.textContent ?? "";
export const alertText = (root: ParentNode) =>
  [...root.querySelectorAll('[role="alert"]')].map((a) => a.textContent).join(" ");
export const button = (root: ParentNode, text: string) => {
  const found = [...root.querySelectorAll("button")].find((b) => b.textContent?.includes(text));
  if (!found) throw new Error(`no button ${text}`);
  return found;
};
export const click = async (root: ParentNode, text: string) => {
  button(root, text).click();
  flush();
  await until(() => !busy(root));
};
export const choose = async (root: ParentNode, name: string, value: string) => {
  const field = root.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!field) throw new Error(`no field ${name}`);
  field.value = value;
  field.dispatchEvent(new Event("change", { bubbles: true }));
  flush();
  await until(() => !busy(root));
};

/** A long log; every hundredth event is about a vault */
export const many = (n: number): Step[] =>
  Array.from({ length: n }, (_, i) =>
    i % 100 === 0 ? { action: "vault-created", subject: BUERO } : {},
  );
