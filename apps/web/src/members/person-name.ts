/**
 * The name the app shows for a member (#190). Only a name the company's root signed with the
 * account's keys shows as a name (MemberView.name, from the checked certificate). What the server
 * alone says shows marked as unconfirmed, wherever a person is listed or picked, so nobody takes
 * it for the name of the keys an entry is wrapped to (DESIGN.md: show trust, don't claim it).
 */
import type { MemberView } from "@kennwort/core";
import { m } from "@kennwort/ui";

type Named = Pick<MemberView, "name" | "unconfirmedName">;

/** Whether the name shown for this person is one the root signed */
export const hasSignedName = (person: Named | undefined) => typeof person?.name === "string";

/** The signed name, else the server's word marked as unconfirmed, else nothing */
export const personLabel = (person: Named | undefined): string | undefined =>
  person?.name ??
  (person?.unconfirmedName ? m.name_unconfirmed({ name: person.unconfirmedName }) : undefined);

/** Whether a label is one personLabel marked: such a label is never shortened to a first name */
export const isMarkedUnconfirmed = (label: string) =>
  label.endsWith(m.name_unconfirmed({ name: "" }).trim());
