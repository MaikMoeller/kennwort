/**
 * Every JSON answer of the server goes out through here, typed by its schema in packages/core
 * (issue #169): a missing field or a wrong type does not compile. TypeScript sees neither lengths and
 * formats nor an extra field in a body that is not written out in the call. The schema is only
 * named, not run: what the server stored itself goes out as it is, and the client checks it.
 */
import { RefusedWire, type WireInput, type WireSchema } from "@kennwort/core";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

export const reply = <S extends WireSchema>(
  c: Context,
  _schema: S,
  body: WireInput<S>,
  status?: ContentfulStatusCode,
  headers?: Record<string, string>,
): Response => c.json(body, status, headers);

/** A refusal the client tells by its status */
export const refuse = (
  c: Context,
  error: string,
  status: ContentfulStatusCode,
  headers?: Record<string, string>,
) => reply(c, RefusedWire, { error }, status, headers);

/** JSON this server stored, which it wrote by the same schema; the client checks it again */
export const storedJson = <S extends WireSchema>(_schema: S, text: string) =>
  JSON.parse(text) as WireInput<S>;
