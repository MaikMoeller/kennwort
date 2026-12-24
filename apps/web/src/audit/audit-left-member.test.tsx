/**
 * The replaced keys of someone who left (P-12, P-20): Anna renewed her keys on day 5 and left on
 * day 8, the company root changed on day 9, and this device never saw her new certificate
 */
import {
  certify,
  checkMembers,
  earlierRoots,
  encodeBytes,
  withEarlierCertificates,
} from "@kennwort/core";
import { anna, person } from "@kennwort/core/testing";
import { ed25519KeyPair, signRootChange } from "@kennwort/crypto";
import { expect, it } from "vitest";
import { dayOf, depsOf, ids, people, type Step, serverOf } from "./audit.test-kit.ts";
import { alertText, show } from "./audit-page.test-kit.tsx";

const replacedRoot = ed25519KeyPair(new Uint8Array(32).fill(1));
const root = ed25519KeyPair(new Uint8Array(32).fill(2));
const company = new Uint8Array(16).fill(1);
const renewed = person(0x21);
type Person = typeof anna;
const seconds = (day: number) => dayOf(day) / 1000;

const certificateOf = (keys: Person, day: number) =>
  certify(replacedRoot.secretKey, {
    accountId: anna.id,
    xwingPublicKey: keys.xwing.publicKey,
    edPublicKey: keys.ed.publicKey,
    companyId: company,
    role: "member",
    issuedAt: seconds(day),
  });

/** Anna as this device sees her, by what the server calls her last certificate and the ones before */
const annaServed = (last: Person, day: number, previous: ReturnType<typeof certificateOf>[]) => {
  const rows = [
    {
      id: anna.id,
      role: "member" as const,
      name: null,
      xwingPublicKey: last.xwing.publicKey,
      edPublicKey: last.ed.publicKey,
      certificate: certificateOf(last, day),
      invitation: null,
      leftAt: dayOf(8),
      previous,
    },
  ] as unknown as Parameters<typeof checkMembers>[1];
  const seen = { [encodeBytes(anna.id)]: seconds(1) };
  const change = signRootChange(replacedRoot.secretKey, root.secretKey, company, seconds(9));
  const views = checkMembers(root.publicKey, rows, seen, [
    { publicKey: replacedRoot.publicKey, until: seconds(9) },
  ]);
  const roots = earlierRoots(root.publicKey, encodeBytes(company), [change]);
  const [view] = withEarlierCertificates(views, rows, roots, seen);
  if (!view) throw new Error("Anna is missing");
  expect(view.status).toBe("former");
  return view;
};

const signed = (keys: Person, day: number): Step => ({
  actor: ids.anna,
  action: "export",
  subject: `export-${day}`,
  signedBy: keys.ed.secretKey,
  time: dayOf(day),
});

/** The log with a line by the replaced key after the renewal, and Anna's certificates as served */
const showForged = (view: ReturnType<typeof annaServed>) => {
  const log = serverOf([
    {},
    signed(renewed, 5),
    { action: "member-certified", subject: ids.anna, time: dayOf(5) },
    signed(anna, 7),
  ]);
  const served = people.map((one, index) => (index === 1 ? view : one));
  return show(depsOf(log, { people: () => served }).deps);
};

it("warns about a line by the key someone replaced before they left", async () => {
  const view = annaServed(renewed, 5, [certificateOf(anna, 1)]);
  expect(alertText(await showForged(view))).toContain("Nr. 3");
});

it("warns as well if the server calls the replaced key their last one", async () => {
  const view = annaServed(anna, 1, [certificateOf(renewed, 5)]);
  expect(alertText(await showForged(view))).toContain("Nr. 3");
});
