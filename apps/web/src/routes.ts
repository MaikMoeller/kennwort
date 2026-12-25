/**
 * The pages of the web app and the address each one has (DESIGN.md, Aufbau: on a phone one screen
 * at a time, chosen by the URL). router.ts reads them from the address with TanStack Router; this
 * writes the address of a page for links.
 */
export type ListFilter =
  | { kind: "all" }
  | { kind: "favorites" }
  | { kind: "to-change" }
  | { kind: "shared" }
  | { kind: "vault"; id: string };

export type Route =
  | { page: "entries"; filter: ListFilter; entry?: string }
  | { page: "generator" }
  | { page: "settings" }
  | { page: "members" }
  /** „Team“: the members tab; /members and /vaults are its other addresses */
  | { page: "team" }
  /** The people and rights of the vaults; `vault` names the one to show (#274) */
  | { page: "vaults"; vault?: string }
  | { page: "import" }
  | { page: "export" }
  /** Einstellungen → „Protokoll“ (#184): the company's audit log, for owners and admins */
  | { page: "audit" }
  | { page: "emergency" }
  | { page: "links" }
  | { page: "notifications" }
  /** The security overview (K-603) */
  | { page: "security" }
  | { page: "renew" }
  /** Einstellungen → „Passphrase ändern“ (issue #185) */
  | { page: "passphrase" }
  /** Einstellungen → „Firmen“ (K-605): the companies of the account, joining and switching */
  | { page: "companies" }
  /** Einstellungen → „Datenschutz“ (K-607): what the server keeps, the download, deleting */
  | { page: "privacy" }
  | { page: "setup" }
  | { page: "unlock" }
  | { page: "recover" }
  | { page: "recover-company" }
  | { page: "pair" }
  | { page: "link" }
  /** Back from the identity provider (K-604): a one-time ticket in the fragment */
  | { page: "oidc" }
  /** A deep link of another app (K-604): /open?link=web+kennwort://vault/<id>/entry/<id> */
  | { page: "open" }
  | { page: "invite"; id: string }
  /** A one-time link's page (K-601): reachable without an account, its secret in the fragment */
  | { page: "secret"; id: string }
  | { page: "not-found" };

const filterPath = (filter: ListFilter) =>
  filter.kind === "all"
    ? "/entries"
    : filter.kind === "vault"
      ? `/vaults/${encodeURIComponent(filter.id)}`
      : `/${filter.kind}`;

/** The address of a list says all of its filter; every navigation makes the filter's object anew */
export const sameFilter = (a: ListFilter, b: ListFilter) => filterPath(a) === filterPath(b);

export const routePath = (route: Route): string => {
  if (route.page === "invite") return `/invite/${encodeURIComponent(route.id)}`;
  if (route.page === "secret") return `/s/${encodeURIComponent(route.id)}`;
  if (route.page === "vaults" && route.vault)
    return `/vaults/${encodeURIComponent(route.vault)}/access`;
  if (route.page !== "entries") return route.page === "not-found" ? "/" : `/${route.page}`;
  const base = filterPath(route.filter);
  return route.entry ? `${base}/${encodeURIComponent(route.entry)}` : base;
};
