// The server's tables (Drizzle). Entries and vaults are ciphertext only; the signed names
// of company and members are readable (docs/sicherheitsdesign.md, P-15); the tables for those follow with K-202 and later.
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** One row: this installation, created on the first start */
export const instance = sqliteTable("instance", {
  id: text("id").primaryKey(),
  createdAt: integer("created_at").notNull(),
});

/** A company (tenant); one server can hold many, strictly apart (K-202) */
export const companies = sqliteTable("companies", {
  id: text("id").primaryKey(),
  createdAt: integer("created_at").notNull(),
  /** The root key's public half (P-07); clients take it only if it matches their pinned fingerprint */
  rootPublicKey: text("root_public_key"),
  /** The policy the root signed (K-304, F-07), as JSON; clients check it, the server only keeps it */
  policy: text("policy"),
  /**
   * The company recovery key's public half (K-307 part c, P-13), base64url; clients deposit to it
   * only when the signed policy names its fingerprint
   */
  recoveryPublicKey: text("recovery_public_key"),
});

/** An account belongs to exactly one company; its keys and ciphertexts follow in later items */
export const accounts = sqliteTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id),
    role: text("role", { enum: ["owner", "admin", "member"] })
      .notNull()
      .default("member"),
    createdAt: integer("created_at").notNull(),
    /** When the account left the company (K-307, P-11), ms; it signs in to nothing any more */
    leftAt: integer("left_at"),
  },
  (table) => [index("accounts_company").on(table.companyId)],
);

export * from "./account-schema.ts";
export * from "./audit-schema.ts";
export * from "./auth-schema.ts";
export * from "./emergency-schema.ts";
export * from "./link-schema.ts";
export * from "./notification-schema.ts";
export * from "./oidc-schema.ts";
export * from "./recovery-schema.ts";
export * from "./sync-schema.ts";

/**
 * The changes of a company's root key (K-307 part f, F-14), as JSON, in the order they came: each
 * signed by its old and its new root; clients take one only after a person confirmed it
 */
export const rootChanges = sqliteTable(
  "root_changes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id),
    change: text("change").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("root_changes_company").on(table.companyId)],
);
