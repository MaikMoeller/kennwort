// #178 (F-07 v2): a new company comes with the policy that signs its name. The server keeps it with
// the company in one step, and only one the root of the same request signed for this company
import { describe, expect, it } from "bun:test";
import { createCompany, encodeBytes, PolicyWire, policyToWire, signPolicy } from "@kennwort/core";
import { ed25519KeyPair } from "@kennwort/crypto";
import { quick } from "../testing/owner-with-keys.ts";
import { signInSetup } from "../testing/sign-in-setup.ts";

const CODE = "setup-code-of-weber-haustechnik";

const start = async () => {
  const setup = await signInSetup({ setupCode: CODE, empty: true });
  const company = createCompany(
    "Heizung-Wasser-Licht-Kupfer",
    { derive: quick },
    { company: "Weber Haustechnik", owner: "Jonas Weber" },
  );
  if (!company.policy) throw new Error("no policy");
  const send = (policy: unknown) =>
    setup.request("/auth/setup", {
      body: {
        code: CODE,
        companyId: encodeBytes(company.companyId),
        accountId: encodeBytes(company.owner.accountId),
        loginPublicKey: encodeBytes(company.owner.upload.loginPublicKey),
        accountSalt: encodeBytes(company.owner.upload.accountSalt),
        rootPublicKey: encodeBytes(company.rootPublicKey),
        ...(policy === undefined ? {} : { policy }),
      },
    });
  const served = async (token: string) =>
    ((await (await setup.request("/api/company", { token })).json()) as { policy: unknown }).policy;
  return { company, policy: company.policy, send, served };
};

const tokenOf = async (response: Response) => ((await response.json()) as { token: string }).token;

describe("the first policy at setup (#178)", () => {
  it("is kept with the company and handed out as it was signed", async () => {
    const s = await start();
    const answer = await s.send(policyToWire(s.policy));
    expect(answer.status).toBe(201);
    const policy = PolicyWire.parse(await s.served(await tokenOf(answer)));
    expect(policy).toEqual(s.policy);
    expect(policy.name).toBe("Weber Haustechnik");
  });

  it("is not needed: an app from before sets up a company without one", async () => {
    const s = await start();
    const answer = await s.send(undefined);
    expect(answer.status).toBe(201);
    expect(await s.served(await tokenOf(answer))).toBeNull();
  });

  it("is refused, and no company made, when it is not this company's first policy", async () => {
    const s = await start();
    const root = s.company.owner.state.rootSecretKey ?? new Uint8Array(32);
    const { signature: _, ...unsigned } = s.policy;
    const wrong = [
      signPolicy(ed25519KeyPair().secretKey, unsigned),
      signPolicy(root, { ...unsigned, companyId: new Uint8Array(16) }),
      signPolicy(root, { ...unsigned, version: 2 }),
      // The server holds no recovery key yet, so no policy may name one
      signPolicy(root, {
        ...unsigned,
        companyRecovery: { enabled: true, fingerprint: new Uint8Array(32) },
      }),
      { ...s.policy, name: "Krause Elektro" },
    ];
    for (const policy of wrong) expect((await s.send(policyToWire(policy))).status).toBe(400);
    expect((await s.send({})).status).toBe(400);
    // Nothing was kept: the same company is still free to set up
    expect((await s.send(policyToWire(s.policy))).status).toBe(201);
  });
});
