import { expect } from "vitest";
import type { z } from "zod";
import { encodeBytes } from "../bytes.ts";

/** `length` bytes as they are on the wire */
export const b = (length: number, fill = 1) => encodeBytes(new Uint8Array(length).fill(fill));
export const raw = (length: number, fill = 1) => new Uint8Array(length).fill(fill);

type Json = Record<string, unknown>;

/** Refused without each field but the optional ones */
export const needsAllOf = (schema: z.ZodType, good: Json, optional: string[] = []) => {
  for (const key of Object.keys(good)) {
    const { [key]: _, ...rest } = good;
    expect([key, schema.safeParse(rest).success]).toEqual([key, optional.includes(key)]);
  }
};

/** Refused with any of these values in place of the good one */
export const refuses = (schema: z.ZodType, good: Json, bad: Record<string, unknown[]>) => {
  expect(schema.safeParse(good).success).toBe(true);
  for (const [key, values] of Object.entries(bad))
    for (const value of values)
      expect([key, value, schema.safeParse({ ...good, [key]: value }).success]).toEqual([
        key,
        value,
        false,
      ]);
};

/** The values one byte shorter and longer than a field of exactly `length` bytes */
export const around = (length: number) => [b(length - 1), b(length + 1)];
