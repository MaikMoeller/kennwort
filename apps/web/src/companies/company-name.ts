/**
 * The name of the company on screen (#178): the one its root signed in the newest policy this
 * account saw (F-07 v2), from the account state, so it is there before the policy loads and offline.
 * Where nobody signed one it is „Eigene Firma“, never a name from anywhere else.
 */
import {
  applyPolicy,
  type PolicyAccount,
  type PolicyDeps,
} from "@kennwort/client/policy/policy.ts";
import { m } from "@kennwort/ui";
import { createMemo, createSignal } from "solid-js";
import type { Session } from "../session/session.ts";

export const companyName = (session: Pick<Session, "opened">) =>
  session.opened()?.state.companyName ?? m.companies_home();

/** The name for a recovery kit: it stays on the kit when the account locks meanwhile */
export const createKitCompany = (session: Pick<Session, "opened">) =>
  createMemo<string | undefined>((held) => (session.opened() ? companyName(session) : held));

/**
 * The name for the kit of someone who just joined: none until the company's policy checked out
 * under the pinned root, and none when it does not. Nothing waits for it: the keys show at once
 */
export const createCheckedCompany = (props: { api: PolicyDeps; session: PolicyAccount }) => {
  const [name, setName] = createSignal<string>();
  const check = async () => {
    const applied = await applyPolicy(props.api, props.session);
    if (applied.ok) setName(applied.value.name ?? m.companies_home());
  };
  return { name, check };
};
