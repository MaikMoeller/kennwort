/**
 * The name of a member as a certificate signs it (F-06 v2, #190): one exact text per name, so two
 * names that look alike on screen are the same bytes or visibly different.
 *
 *   name = NFC, white space joined to single spaces and trimmed, 1 to 64 UTF-16 units, and no
 *          character that shows nothing or changes the direction of the text
 *
 * The company's name in the policy (F-07 v2, #178) follows the same rule. The signer cleans what a person typed; everyone who checks takes only a name that is clean
 * already. Letters of different scripts that look alike (Latin a, Cyrillic а) stay possible: only
 * an owner or admin signs a name, and they see it when they do.
 */
export const MEMBER_NAME_LENGTH = 64;

/**
 * Controls, format characters (bidi marks, embeddings and isolates, zero-width, soft hyphen, tags),
 * private use, lone surrogates, line and paragraph separators, everything a renderer ignores by
 * default (variation selectors, fillers), and the braille blank: General_Category and
 * Default_Ignorable_Code_Point of UAX #44 (5.7.1 and DerivedCoreProperties.txt), bidi controls of
 * UAX #9 (2.1 to 2.6). Code points without an assignment (Cn) too: NFC is stable only for assigned
 * ones (UAX #15, section 3: an unassigned one "might not be in normalized form according to a
 * future version of Unicode"), and a later version may make one a format character
 */
const HIDDEN =
  /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Cn}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/u;

/** The name to sign for what a person typed; undefined when it cannot be one */
export const cleanMemberName = (typed: string): string | undefined => {
  // Checked before trimming: trim() would quietly drop a byte order mark or a line break at an end
  if (HIDDEN.test(typed)) return undefined;
  const name = typed
    .normalize("NFC")
    .replace(/\p{Zs}+/gu, " ")
    .trim();
  return name.length > 0 && name.length <= MEMBER_NAME_LENGTH ? name : undefined;
};

/** Whether a name from the wire is in its one clean form */
export const isMemberName = (name: string) => cleanMemberName(name) === name;

const folded = (name: string) =>
  (cleanMemberName(name) ?? name).normalize("NFKC").toLowerCase().normalize("NFKC");

/** Whether two names read the same: no two members of a company get such names signed */
export const sameMemberName = (a: string, b: string) => folded(a) === folded(b);
