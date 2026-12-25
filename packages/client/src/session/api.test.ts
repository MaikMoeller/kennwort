import type { EnrolmentWire, PairingKeyWire, StateUpdate } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import { type Call, callerOf, type EmptyBody } from "./api.ts";

// Issue #169: a call's body is held to the schema the server reads it with. The directives are
// the test: `tsc` fails on one that has no error to expect.
describe("Call", () => {
  const recorder = () => {
    const bodies: unknown[] = [];
    const call = callerOf(async (_, init) => {
      bodies.push(init?.body);
      return Response.json({});
    }, undefined);
    return { bodies, call };
  };

  it("does not compile a body that leaves the server's schema", async () => {
    const wrong = [
      // @ts-expect-error a body without a schema
      (call: Call) => call("PUT", "/x", { open: true }),
      // @ts-expect-error a field is missing
      (call: Call) => call<typeof StateUpdate>("PUT", "/x", { state: "AAAA" }),
      // @ts-expect-error a field has another type
      (call: Call) => call<typeof EnrolmentWire>("PUT", "/x", { open: "yes" }),
      // @ts-expect-error a field the schema does not have
      (call: Call) => call<typeof EnrolmentWire>("PUT", "/x", { open: true, more: 1 }),
      // @ts-expect-error bytes go out as text
      (call: Call) => call<typeof PairingKeyWire>("PUT", "/x", { publicKey: Uint8Array.of(1) }),
      // @ts-expect-error a field in a body that has none
      (call: Call) => call<EmptyBody>("POST", "/x", { more: 1 }),
    ];
    const { bodies, call } = recorder();
    for (const send of wrong) await send(call);
    expect(bodies).toHaveLength(wrong.length);
  });

  it("sends the body as it is, an empty one too, and none where there is none", async () => {
    const { bodies, call } = recorder();
    await call<typeof EnrolmentWire>("PUT", "/x", { open: true });
    await call<EmptyBody>("POST", "/x", {});
    await call("GET", "/x", undefined, "token");
    expect(bodies).toEqual(['{"open":true}', "{}", undefined]);
  });
});
