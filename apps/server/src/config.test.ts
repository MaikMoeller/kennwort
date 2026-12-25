import { describe, expect, it } from "vitest";
import { readConfig } from "./config.ts";
import { DEFAULT_LIMITS } from "./limits/limits.ts";

const SECRET = "a-secret-of-at-least-thirty-two-characters";
const base = { KENNWORT_AUTH_SECRET: SECRET };
const HOUR = 60 * 60 * 1000;

describe("readConfig", () => {
  it("has defaults for every setting but the secret", () => {
    expect(readConfig(base)).toEqual({
      ok: true,
      value: {
        port: 8100,
        database: "data/kennwort.db",
        logLevel: "info",
        publicUrl: "http://localhost:8100",
        authSecret: SECRET,
        behindProxy: false,
        logAddresses: true,
        secure: false,
        push: { subject: "http://localhost:8100", extraHosts: [] },
        pwnedUrl: "https://api.pwnedpasswords.com/range/",
        updateCheck: true,
        limits: DEFAULT_LIMITS,
        backup: { dir: undefined, intervalMs: 24 * HOUR, keep: 7, maxAgeMs: undefined },
      },
    });
  });

  // #181
  it("reads the limits, each a whole number of at least 1", () => {
    const read = readConfig({
      ...base,
      KENNWORT_LIMIT_VAULTS: "50",
      KENNWORT_LIMIT_VAULTS_PER_ACCOUNT: "5",
      KENNWORT_LIMIT_VERSIONS: "20",
      KENNWORT_LIMIT_STORAGE_MB: "3",
      KENNWORT_LIMIT_ATTACHMENT_MB: "50",
      KENNWORT_LIMIT_ATTACHMENT_STORAGE_MB: "2048",
    });
    expect(read).toMatchObject({
      ok: true,
      value: {
        limits: {
          companyVaults: 50,
          accountVaults: 5,
          entryVersions: 20,
          companyBytes: 3 * 1024 * 1024,
          attachmentBytes: 50 * 1024 * 1024,
          companyAttachmentBytes: 2 * 1024 * 1024 * 1024,
        },
      },
    });
    expect(DEFAULT_LIMITS).toEqual({
      companyVaults: 1000,
      accountVaults: 200,
      entryVersions: 1000,
      companyBytes: 1024 * 1024 * 1024,
      attachmentBytes: 25 * 1024 * 1024,
      companyAttachmentBytes: 1024 * 1024 * 1024,
    });
    for (const name of [
      "KENNWORT_LIMIT_VAULTS",
      "KENNWORT_LIMIT_VAULTS_PER_ACCOUNT",
      "KENNWORT_LIMIT_VERSIONS",
      "KENNWORT_LIMIT_STORAGE_MB",
      "KENNWORT_LIMIT_ATTACHMENT_MB",
      "KENNWORT_LIMIT_ATTACHMENT_STORAGE_MB",
    ])
      for (const value of ["0", "-1", "1.5", "viele", "", "1e3", "10000000"])
        expect(readConfig({ ...base, [name]: value })).toEqual({ ok: false, error: [name] });
  });

  it("reads the settings from the environment", () => {
    const env = {
      ...base,
      KENNWORT_PORT: "18100",
      KENNWORT_DATABASE: ":memory:",
      KENNWORT_LOG_LEVEL: "warn",
      KENNWORT_PUBLIC_URL: "https://kennwort.weber-haustechnik.test",
      KENNWORT_BEHIND_PROXY: "true",
    };
    expect(readConfig(env)).toEqual({
      ok: true,
      value: {
        port: 18100,
        database: ":memory:",
        logLevel: "warn",
        publicUrl: "https://kennwort.weber-haustechnik.test",
        authSecret: SECRET,
        behindProxy: true,
        logAddresses: true,
        secure: true,
        push: { subject: "https://kennwort.weber-haustechnik.test", extraHosts: [] },
        pwnedUrl: "https://api.pwnedpasswords.com/range/",
        updateCheck: true,
        limits: DEFAULT_LIMITS,
        backup: { dir: undefined, intervalMs: 24 * HOUR, keep: 7, maxAgeMs: undefined },
      },
    });
  });

  it("serves the web build from KENNWORT_WEB_ROOT, and only then", () => {
    const read = readConfig({ ...base, KENNWORT_WEB_ROOT: "/srv/kennwort/web" });
    expect(read.ok && read.value.webRoot).toBe("/srv/kennwort/web");
    expect(readConfig(base)).toMatchObject({ ok: true, value: { webRoot: undefined } });
    expect(readConfig({ ...base, KENNWORT_WEB_ROOT: "" })).toEqual({
      ok: false,
      error: ["KENNWORT_WEB_ROOT"],
    });
  });

  it("counts as secure only behind an https public address", () => {
    const at = (url: string) => {
      const read = readConfig({ ...base, KENNWORT_PUBLIC_URL: url });
      return read.ok && read.value.secure;
    };
    expect(at("https://kennwort.weber-haustechnik.test")).toBe(true);
    expect(at("http://localhost:8100")).toBe(false);
  });

  it("asks for updates unless KENNWORT_UPDATE_CHECK is false, and takes only true or false", () => {
    const check = (value: string) => readConfig({ ...base, KENNWORT_UPDATE_CHECK: value });
    expect(check("false")).toMatchObject({ ok: true, value: { updateCheck: false } });
    expect(check("true")).toMatchObject({ ok: true, value: { updateCheck: true } });
    expect(check("no")).toEqual({ ok: false, error: ["KENNWORT_UPDATE_CHECK"] });
  });

  it("takes only true or false for being behind a proxy", () => {
    expect(readConfig({ ...base, KENNWORT_BEHIND_PROXY: "yes" })).toEqual({
      ok: false,
      error: ["KENNWORT_BEHIND_PROXY"],
    });
  });

  it("needs a secret of at least 32 characters and an http(s) public address", () => {
    expect(readConfig({})).toEqual({ ok: false, error: ["KENNWORT_AUTH_SECRET"] });
    expect(readConfig({ KENNWORT_AUTH_SECRET: "short" })).toEqual({
      ok: false,
      error: ["KENNWORT_AUTH_SECRET"],
    });
    expect(readConfig({ ...base, KENNWORT_PUBLIC_URL: "ftp://x.test" })).toEqual({
      ok: false,
      error: ["KENNWORT_PUBLIC_URL"],
    });
  });

  it.each(["0x1F90", "1e3", " 8100 ", "0", "-1", ""])("refuses the port %j", (port) => {
    expect(readConfig({ ...base, KENNWORT_PORT: port })).toEqual({
      ok: false,
      error: ["KENNWORT_PORT"],
    });
  });

  it("takes a mirror for the leak check, or off (K-603)", () => {
    const mirror = readConfig({
      ...base,
      KENNWORT_PWNED_URL: "http://pwned.weber.test:8080/range/",
    });
    expect(mirror.ok && mirror.value.pwnedUrl).toBe("http://pwned.weber.test:8080/range/");
    const off = readConfig({ ...base, KENNWORT_PWNED_URL: "off" });
    expect(off.ok && off.value.pwnedUrl).toBeUndefined();
    for (const url of ["ftp://pwned.test/range/", "https://pwned.test/range", "anything"])
      expect(readConfig({ ...base, KENNWORT_PWNED_URL: url })).toEqual({
        ok: false,
        error: ["KENNWORT_PWNED_URL"],
      });
  });

  it("names the settings it cannot read", () => {
    expect(readConfig({ ...base, KENNWORT_PORT: "70000", KENNWORT_LOG_LEVEL: "loud" })).toEqual({
      ok: false,
      error: ["KENNWORT_PORT", "KENNWORT_LOG_LEVEL"],
    });
  });

  it("reads Web Push: off, its sender and more push services (K-602)", () => {
    expect(readConfig({ ...base, KENNWORT_PUSH: "false" })).toEqual({
      ok: true,
      value: expect.objectContaining({ push: undefined }),
    });
    const env = {
      ...base,
      KENNWORT_PUSH_SUBJECT: "mailto:it@weber-haustechnik.test",
      KENNWORT_PUSH_HOSTS: "push.weber.test,autopush.example",
    };
    expect(readConfig(env)).toEqual({
      ok: true,
      value: expect.objectContaining({
        push: {
          subject: "mailto:it@weber-haustechnik.test",
          extraHosts: ["push.weber.test", "autopush.example"],
        },
      }),
    });
    for (const [name, value] of [
      ["KENNWORT_PUSH", "yes"],
      ["KENNWORT_PUSH_SUBJECT", "http://weber.test"],
      ["KENNWORT_PUSH_SUBJECT", "it@weber.test"],
      ["KENNWORT_PUSH_HOSTS", "push.weber.test, other.test"],
      ["KENNWORT_PUSH_HOSTS", "https://push.weber.test"],
    ])
      expect(readConfig({ ...base, [name as string]: value })).toEqual({
        ok: false,
        error: [name],
      });
  });

  it("lets the operator keep addresses out of the security log (#196)", () => {
    const off = readConfig({ ...base, KENNWORT_LOG_ADDRESSES: "false" });
    expect(off.ok && off.value.logAddresses).toBe(false);
    const on = readConfig({ ...base, KENNWORT_LOG_ADDRESSES: "true" });
    expect(on.ok && on.value.logAddresses).toBe(true);
    expect(readConfig({ ...base, KENNWORT_LOG_ADDRESSES: "kurz" })).toEqual({
      ok: false,
      error: ["KENNWORT_LOG_ADDRESSES"],
    });
  });

  it("takes a token for the operator's status of at least 32 characters, never the session secret (#197)", () => {
    expect(readConfig(base)).toMatchObject({ ok: true, value: { operatorToken: undefined } });
    const token = "operator-token-of-weber-haustechnik-2026";
    expect(readConfig({ ...base, KENNWORT_OPERATOR_TOKEN: token })).toMatchObject({
      ok: true,
      value: { operatorToken: token },
    });
    for (const bad of ["", "short", "x".repeat(31), SECRET])
      expect(readConfig({ ...base, KENNWORT_OPERATOR_TOKEN: bad })).toEqual({
        ok: false,
        error: ["KENNWORT_OPERATOR_TOKEN"],
      });
  });

  it("reads the automatic backups: directory, interval, retention and the age that counts as old (#188)", () => {
    const backup = (env: Record<string, string>) => {
      const config = readConfig({ ...base, ...env });
      return config.ok ? config.value.backup : config.error;
    };
    // With a directory, a backup is old after three intervals unless the limit is set
    expect(backup({ KENNWORT_BACKUP_DIR: "/backups" })).toEqual({
      dir: "/backups",
      intervalMs: 24 * HOUR,
      keep: 7,
      maxAgeMs: 72 * HOUR,
    });
    expect(
      backup({
        KENNWORT_BACKUP_DIR: "/backups",
        KENNWORT_BACKUP_INTERVAL_HOURS: "6",
        KENNWORT_BACKUP_KEEP: "30",
      }),
    ).toEqual({ dir: "/backups", intervalMs: 6 * HOUR, keep: 30, maxAgeMs: 18 * HOUR });
    // Without one the server makes none; the notice comes only when the limit is set
    expect(backup({ KENNWORT_BACKUP_MAX_AGE_HOURS: "48" })).toEqual({
      dir: undefined,
      intervalMs: 24 * HOUR,
      keep: 7,
      maxAgeMs: 48 * HOUR,
    });
  });

  it("takes the backup directory only as an absolute path and reads it without its detours (#188)", () => {
    const dir = (path: string) => {
      const config = readConfig({ ...base, KENNWORT_BACKUP_DIR: path });
      return config.ok ? config.value.backup.dir : config.error;
    };
    expect(dir("/data/../backups//nightly/")).toBe("/backups/nightly");
    expect(dir("/backups/./a/../b")).toBe("/backups/b");
    for (const path of ["", "backups", "./backups", "../backups", "~/backups", "/backups\0/x"])
      expect(dir(path)).toEqual(["KENNWORT_BACKUP_DIR"]);
  });

  it("refuses an age below the interval where the server backs up itself: it would tell every day (#188)", () => {
    const check = (env: Record<string, string>) => {
      const config = readConfig({ ...base, KENNWORT_BACKUP_INTERVAL_HOURS: "24", ...env });
      return config.ok ? "ok" : config.error;
    };
    const dir = { KENNWORT_BACKUP_DIR: "/backups" };
    expect(check({ ...dir, KENNWORT_BACKUP_MAX_AGE_HOURS: "12" })).toEqual([
      "KENNWORT_BACKUP_MAX_AGE_HOURS",
    ]);
    expect(check({ ...dir, KENNWORT_BACKUP_MAX_AGE_HOURS: "24" })).toBe("ok");
    // Without a directory the interval means nothing: backups by hand come as the operator likes
    expect(check({ KENNWORT_BACKUP_MAX_AGE_HOURS: "12" })).toBe("ok");
  });

  it("refuses an interval, a retention or an age that is no whole number within bounds (#188)", () => {
    const bad: [string, string[]][] = [
      ["KENNWORT_BACKUP_INTERVAL_HOURS", ["0", "-1", "1.5", "721", "daily", ""]],
      ["KENNWORT_BACKUP_KEEP", ["0", "366", "all", "3 "]],
      ["KENNWORT_BACKUP_MAX_AGE_HOURS", ["0", "8761", "never"]],
    ];
    for (const [name, values] of bad)
      for (const value of values)
        expect(readConfig({ ...base, [name]: value })).toEqual({ ok: false, error: [name] });
  });
});
