/**
 * The installation files in docker/ (K-703) against the code they install: Caddy's headers against
 * the one table of security headers (packages/core, P-16), every setting against config.ts, the
 * image and the Quadlet units against Compose. Docker, Caddy and Podman are not needed: the files
 * are read as text, YAML and INI. The release workflow builds the image and validates the Caddyfiles
 * with Caddy itself.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { appHeaders } from "@kennwort/core/headers";
import { describe, expect, it } from "vitest";
import { MAX_BODY_BYTES } from "../limits/limits.ts";

const root = join(import.meta.dirname, "..", "..", "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const withoutComments = (text: string) =>
  text
    .split("\n")
    .filter((line) => !line.trim().startsWith("#"))
    .join("\n");

/** Every setting config.ts reads */
const settings = () => [
  ...new Set(
    [...read("apps/server/src/config.ts").matchAll(/\b(KENNWORT_[A-Z_]+):/g)].map((m) => m[1]),
  ),
];

/**
 * The release the examples install (#187): a fixed version, never `latest`, so an update happens
 * when the operator raises it, after a backup (docs/updates.md)
 */
const pinned = () => /^# KENNWORT_VERSION=(\S+)$/m.exec(read("docker/kennwort.env.example"))?.[1];

/** The name/value pairs of a Caddy `header` block, names in lower case; `-Name` deletes */
const headerBlock = (caddyfile: string) => {
  const block = /^\t\theader \{\n([\s\S]*?)\n\t\t\}/m.exec(caddyfile)?.[1] ?? "";
  const set: Record<string, string> = {};
  const removed: string[] = [];
  for (const line of block.split("\n").map((l) => l.trim())) {
    if (line.startsWith("-")) removed.push(line.slice(1).toLowerCase());
    const pair = /^([A-Za-z-]+) "(.*)"$/.exec(line);
    if (pair?.[1] && pair[2] !== undefined) set[pair[1].toLowerCase()] = pair[2];
  }
  return { set, removed };
};

describe("Caddyfile (Caddy in front of the server)", () => {
  const caddyfile = withoutComments(read("docker/Caddyfile"));

  it("passes everything to the server and sets no header of its own", () => {
    expect(caddyfile).toContain("reverse_proxy kennwort:8100");
    expect(caddyfile).not.toMatch(/\bheader\b/);
    expect(caddyfile.trim().split("\n")[0]).toBe("{$KENNWORT_DOMAIN} {");
  });

  it("passes nothing under /operator on: the status is asked on the server itself (#197)", () => {
    expect(caddyfile).toContain("@operator path /operator /operator/*");
    expect(caddyfile).toContain("respond @operator 404");
  });
});

// #181: Caddy refuses a body over the server's limit before it reaches the server
describe("the body limit in front of the server", () => {
  it.each(["docker/Caddyfile", "docker/Caddyfile.static"])("%s caps request bodies", (file) => {
    const caddyfile = withoutComments(read(file));
    const size = /^\trequest_body \{\n\t\tmax_size (\d+)MiB\n\t\}$/m.exec(caddyfile)?.[1];
    expect(Number(size) * 1024 * 1024).toBe(MAX_BODY_BYTES);
    // Before the proxy, for every path
    expect(caddyfile.indexOf("request_body")).toBeLessThan(caddyfile.indexOf("reverse_proxy"));
  });
});

// #181, "Limits stehen in docs/verwaltung.md"
describe("the limits in the documentation", () => {
  const limits = settings().filter((name) => name?.startsWith("KENNWORT_LIMIT_"));
  const config = read("apps/server/src/config.ts");
  /** A number as the docs write it: 1 000 with a narrow gap, or plain */
  const written = (n: number) => [String(n), n.toLocaleString("de-DE").replace(/\./g, " ")];

  it("docs/verwaltung.md names every limit with its setting and default", () => {
    const docs = read("docs/verwaltung.md");
    expect(limits).toHaveLength(4);
    for (const name of limits) {
      const value = new RegExp(`${name}: limit\\((\\d[\\d_]*)`).exec(config)?.[1];
      const row = docs.split("\n").find((line) => line.includes(`\`${name}\``)) ?? "";
      expect([name, row !== ""]).toEqual([name, true]);
      const standard = Number(value?.replace(/_/g, ""));
      expect([name, written(standard).some((text) => row.includes(text))]).toEqual([name, true]);
    }
    expect(docs).toContain("2 MiB");
    expect(docs).toContain("1 MiB");
  });

  it("docs/installation.md lists them among the settings", () => {
    const docs = read("docs/installation.md");
    for (const name of limits) expect([name, docs.includes(`\`${name}\``)]).toEqual([name, true]);
  });
});

describe("Caddyfile.static (Caddy serves the web build)", () => {
  const caddyfile = withoutComments(read("docker/Caddyfile.static"));

  it("sends exactly the app's headers behind https, as the server would", () => {
    const { set, removed } = headerBlock(caddyfile);
    expect(set).toEqual(appHeaders({ secure: true }));
    expect(removed).toEqual(["server"]);
  });

  it("never weakens the policy: no unsafe-inline, no eval, nothing but 'self'", () => {
    const policy = headerBlock(caddyfile).set["content-security-policy"] ?? "";
    expect(policy).not.toMatch(/unsafe|data:|blob:|\*|https?:/);
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("frame-ancestors 'none'");
  });

  it("sets headers in no other place than the one block and the cache and type rules", () => {
    const others = caddyfile
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("header ") && line !== "header {");
    expect(others).toEqual([
      'header @assets Cache-Control "public, max-age=31536000, immutable"',
      'header @other Cache-Control "no-cache"',
      'header @manifest Content-Type "application/manifest+json"',
      'header @signature Content-Type "text/plain; charset=utf-8"',
    ]);
  });

  it("passes the server's own paths on, which keep the sandbox policy the server sets", () => {
    // /operator is not among them (#197)
    expect(caddyfile).toContain("@server path /api /api/* /auth /auth/* /health\n");
    expect(caddyfile).toMatch(/handle @server \{\n\t\treverse_proxy kennwort:8100\n\t\}/);
  });

  it("serves no dotfile and index.html for every page without a file extension", () => {
    expect(caddyfile).toContain("respond @hidden 404");
    expect(caddyfile).toContain("rewrite @page /index.html");
  });
});

describe("compose.yaml", () => {
  const compose = Bun.YAML.parse(read("docker/compose.yaml")) as {
    services: Record<string, Record<string, unknown>>;
    volumes: Record<string, unknown>;
  };
  const server = compose.services.kennwort ?? {};

  it("runs the image read-only, without capabilities, with the database in a volume", () => {
    // Compose takes the version from .env and a fixed one without, never `latest` (#187)
    expect(pinned()).toMatch(/^\d+\.\d+\.\d+$/);
    expect(server.image).toBe(
      `ghcr.io/speicherstadt/kennwort:${"$"}{KENNWORT_VERSION:-${pinned()}}`,
    );
    expect(server.read_only).toBe(true);
    expect(server.cap_drop).toEqual(["ALL"]);
    expect(server.security_opt).toEqual(["no-new-privileges:true"]);
    expect(server.volumes).toEqual(["kennwort-data:/data"]);
    expect(server.ports).toBeUndefined();
    expect(Object.keys(compose.volumes)).toContain("kennwort-data");
  });

  it("limits the logs of both containers, which Docker otherwise keeps without end (#197)", () => {
    for (const service of Object.values(compose.services))
      expect(service.logging).toEqual({
        driver: "json-file",
        options: { "max-size": "10m", "max-file": "5" },
      });
  });

  it("sets only settings config.ts knows", () => {
    const known = settings();
    for (const name of Object.keys(server.environment as object)) expect(known).toContain(name);
  });

  it("puts Caddy in front with the Caddyfile and waits until the server is healthy", () => {
    const caddy = compose.services.caddy ?? {};
    expect(caddy.volumes).toContain("./Caddyfile:/etc/caddy/Caddyfile:ro");
    expect(caddy.depends_on).toEqual({ kennwort: { condition: "service_healthy" } });
    expect(caddy.ports).toEqual(["80:80", "443:443", "443:443/udp"]);
  });
});

describe("Dockerfile", () => {
  const dockerfile = read("docker/Dockerfile");

  it("builds with the Bun version of package.json", () => {
    const pkg = JSON.parse(read("package.json")) as { packageManager: string };
    expect(dockerfile).toContain(`FROM oven/bun:${pkg.packageManager.replace("bun@", "")}@sha256:`);
  });

  it("runs as an unprivileged user without a shell, with a healthcheck on /health", () => {
    expect(dockerfile).toContain("FROM gcr.io/distroless/cc-debian12:nonroot");
    expect(dockerfile).toContain("USER 65532:65532");
    expect(dockerfile).toContain('CMD ["/app/kennwort-server", "health"]');
    expect(dockerfile).toContain('VOLUME ["/data"]');
  });

  it("sets only settings config.ts knows, the web build among them", () => {
    const env = /ENV (KENNWORT_[\s\S]*?)\nUSER/.exec(dockerfile)?.[1] ?? "";
    const names = [...env.matchAll(/(KENNWORT_[A-Z_]+)=/g)].map((m) => m[1]);
    expect(names).toEqual(["KENNWORT_PORT", "KENNWORT_DATABASE", "KENNWORT_WEB_ROOT"]);
    for (const name of names) expect(settings()).toContain(name);
  });
});

/** An INI file as Quadlet reads it: sections of keys, a key given twice keeps every value */
const ini = (text: string) => {
  const sections: Record<string, Record<string, string[]>> = {};
  let current: Record<string, string[]> = {};
  for (const line of withoutComments(text)
    .split("\n")
    .map((l) => l.trim())) {
    const section = /^\[(\w+)\]$/.exec(line)?.[1];
    if (section) sections[section] = current = {};
    const pair = /^(\w+)=(.*)$/.exec(line);
    if (pair?.[1] && pair[2] !== undefined)
      current[pair[1]] = [...(current[pair[1]] ?? []), pair[2]];
  }
  return sections;
};

describe("Quadlet units", () => {
  const dir = "docker/quadlet";
  const units = Object.fromEntries(
    readdirSync(join(root, dir)).map((file) => [file, ini(read(`${dir}/${file}`))]),
  );
  const server = units["kennwort.container"]?.Container ?? {};

  it("run the same image as Compose, read-only, without capabilities, with the healthcheck", () => {
    expect(server.Image).toEqual([`ghcr.io/speicherstadt/kennwort:${pinned()}`]);
    // A fixed tag never changes: nothing for `podman auto-update` to pull unasked
    expect(server.AutoUpdate).toBeUndefined();
    expect(server.ReadOnly).toEqual(["true"]);
    expect(server.DropCapability).toEqual(["all"]);
    expect(server.NoNewPrivileges).toEqual(["true"]);
    expect(server.HealthCmd).toEqual(["/app/kennwort-server health"]);
    expect(server.Volume).toEqual(["kennwort-data.volume:/data"]);
    expect(server.PublishPort).toBeUndefined();
  });

  it("refer only to networks and volumes this folder defines", () => {
    for (const unit of ["kennwort.container", "kennwort-caddy.container"]) {
      const container = units[unit]?.Container ?? {};
      for (const reference of [...(container.Network ?? []), ...(container.Volume ?? [])]) {
        const name = reference.split(":")[0] ?? "";
        if (name.endsWith(".network") || name.endsWith(".volume"))
          expect(Object.keys(units)).toContain(name);
      }
    }
  });

  it("give Caddy the same Caddyfile and start it after the server", () => {
    const caddy = units["kennwort-caddy.container"] ?? {};
    expect(caddy.Container?.Volume).toContain("/etc/kennwort/Caddyfile:/etc/caddy/Caddyfile:ro,Z");
    expect(caddy.Unit?.Requires).toEqual(["kennwort.service"]);
  });

  it("read settings that config.ts knows, besides the domain for Caddy", () => {
    const example = withoutComments(read("docker/kennwort.env.example"));
    const names = [...example.matchAll(/^(KENNWORT_[A-Z_]+)=/gm)].map((m) => m[1]);
    expect(names).toContain("KENNWORT_AUTH_SECRET");
    for (const name of names.filter((n) => n !== "KENNWORT_DOMAIN"))
      expect(settings()).toContain(name);
  });
});

describe("the version the examples install (#187)", () => {
  const numbers = (version: string) => version.split("-")[0]?.split(".").map(Number) ?? [];

  it("is a release that exists: not ahead of this repository's version", () => {
    const [major = 0, minor = 0, patch = 0] = numbers(pinned() ?? "");
    const pkg = JSON.parse(read("package.json")) as { version: string };
    const [M = 0, m = 0, p = 0] = numbers(pkg.version);
    expect(major * 1e6 + minor * 1e3 + patch).toBeLessThanOrEqual(M * 1e6 + m * 1e3 + p);
  });

  it("is named nowhere as `latest`, in no example and in no command of the docs", () => {
    const files = [
      "docker/compose.yaml",
      "docker/quadlet/kennwort.container",
      "docker/kennwort.env.example",
      "docs/installation.md",
      "docs/backup.md",
    ];
    for (const file of files) expect(read(file)).not.toMatch(/kennwort:latest|:-latest/);
    // The number lives in the three examples a test keeps alike; the docs take placeholders
    for (const file of files.filter((name) => name.startsWith("docs/")))
      expect(read(file)).not.toContain(`kennwort:${pinned()}`);
    // docs/updates.md explains the tag in its table; its commands do not use it
    const commands = [...read("docs/updates.md").matchAll(/```sh\n([\s\S]*?)```/g)].map(
      (m) => m[1],
    );
    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) expect(command).not.toContain("latest");
  });

  it("is raised by hand after a release, and the docs and the bump workflow say so", () => {
    const release = read("docs/updates.md").split("## Wie ein Release entsteht")[1] ?? "";
    for (const file of [
      "docker/compose.yaml",
      "docker/quadlet/kennwort.container",
      "docker/kennwort.env.example",
    ])
      expect(release).toContain(file);
    expect(read(".github/workflows/bump.yml")).not.toContain("nothing else needs raising");
  });
});
