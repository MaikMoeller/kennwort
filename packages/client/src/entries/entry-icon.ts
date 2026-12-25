/**
 * What stands before an entry, the same in the list, the open entry and the extension's popup: the
 * first letter of a login's title (#271), as most entries are logins, and the icon of every other
 * kind (K-306 part 2). Never a website's logo: loading it would tell where someone has an account.
 */

import {
  Braces,
  CreditCard,
  FingerprintPattern,
  type IconNode,
  IdCard,
  KeyRound,
  SquareTerminal,
  StickyNote,
  Wifi,
} from "@kennwort/ui/icons";
import type { EntryType } from "./entry-types.ts";

const entryIcon: Record<EntryType, IconNode> = {
  login: KeyRound,
  note: StickyNote,
  wifi: Wifi,
  card: CreditCard,
  "ssh-key": SquareTerminal,
  "api-key": Braces,
  identity: IdCard,
  passkey: FingerprintPattern,
};

// One for all rows: making a segmenter costs far more than using it. The rules for characters
// (UAX #29) do not depend on the language
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const firstCharacter = (text: string) => segmenter.segment(text).containing(0)?.segment ?? "";

/**
 * What shows nothing at the start of a title: spaces, control characters, everything Unicode says to
 * ignore (marks of direction, joiners, fillers), halves of surrogate pairs, the empty Braille
 * pattern, and accents without a letter before them
 */
const UNSEEN =
  /^[\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\p{Cs}\p{M}\u2800\ufff9-\ufffb]+/u;

/** In upper case only where titles use it (not in Georgian) and one character stays one (not ß) */
const capital = (character: string) => {
  const upper = character.toUpperCase();
  return /\p{Changes_When_Titlecased}/u.test(character) && firstCharacter(upper) === upper
    ? upper
    : character;
};

/**
 * The same with the quotes and brackets that open a title: „Bank“ and (alt) Bank are found by their
 * first letter
 */
const BEFORE_LETTER =
  /^[\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}\p{Cs}\p{M}\u2800\ufff9-\ufffb\p{Ps}\p{Pi}\p{Pf}"']+/u;

/** The first character that stands for a title; a quote or bracket only where nothing else does */
const firstOf = (title: string) =>
  firstCharacter(title.replace(BEFORE_LETTER, "") || title.replace(UNSEEN, ""));

/** The character or the icon that stands for an entry; decorative, its title says the same */
export const entryMark = (entry: { type: EntryType; title: string }): string | IconNode =>
  (entry.type === "login" && capital(firstOf(entry.title))) || entryIcon[entry.type];
