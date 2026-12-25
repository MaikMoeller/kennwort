/**
 * Programs built with `bun build --compile` read .env and bunfig.toml from the folder they are
 * started in, unless the build turns it off (Bun's docs, bundler/executables, "Automatic config
 * loading"; tsconfig.json and package.json are off by default). Kennwort's take their settings from
 * the environment only: every build must have both flags, and the built programs must hold to it.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const FLAGS = ["--no-compile-autoload-dotenv", "--no-compile-autoload-bunfig"];

/** Each build of a program in the text: a shell command, a list of arguments, or Bun.build */
const compileCommands = (text: string) =>
  [
    ...text
      .replace(/\\\n/g, " ")
      .matchAll(
        /[^\n]*\bbuild\b[^\n]* --compile\b[^\n]*|\[[^\]]*"--compile"[^\]]*|\bcompile:\s*(?:true|[{"'`])/g,
      ),
  ].map(([command]) => command);

/** Everything that may build a program: not the docs, and no comment that only mentions it */
const buildFiles = () =>
  spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
  })
    .stdout.split("\n")
    .filter((path) => /(\.(json|ya?ml|sh|[cm]?[jt]sx?)|Dockerfile)$/.test(path))
    .filter((path) => path !== "scripts/compile-flags.test.ts" && existsSync(join(root, path)));

const withoutComments = (text: string) =>
  text
    .split("\n")
    .filter((line) => !/^\s*(\*|\/\/|\/\*|#)/.test(line))
    .join("\n");

describe("every build of a program", () => {
  const found = buildFiles().flatMap((path) =>
    compileCommands(withoutComments(readFileSync(join(root, path), "utf8"))).map((command) => ({
      path,
      command,
    })),
  );

  it.each([
    "bun build --compile a.ts",
    "bun build --minify --compile a.ts",
    "bun build a.ts --compile --outfile x",
    "bun build \\\n  --compile a.ts",
    '["build", "--minify", "--compile", "a.ts"]',
    "Bun.build({ compile: true })",
    "Bun.build({ compile: { outfile } })",
    'Bun.build({ compile: "bun-linux-x64" })',
  ])("is recognised: %j", (command) => {
    expect(compileCommands(command)).toHaveLength(1);
  });

  it("is found: the packages, the release and the tests", () => {
    const paths = found.map(({ path }) => path);
    for (const path of ["apps/cli/package.json", "apps/server/package.json"])
      expect(paths).toContain(path);
    expect(paths.filter((path) => path === ".github/workflows/release.yml")).toHaveLength(2);
  });

  it("turns off reading settings from the current folder", () => {
    expect(found.filter(({ command }) => !FLAGS.every((flag) => command.includes(flag)))).toEqual(
      [],
    );
  });
});

const folders: string[] = [];
const newFolder = (prefix: string) => {
  const folder = mkdtempSync(join(tmpdir(), prefix));
  folders.push(folder);
  return folder;
};

// The built programs are over 100 MB each
afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** Built by the package's own command, only into another file */
const built = (app: string, name: string) => {
  const folder = join(root, "apps", app);
  const { scripts } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  const binary = join(newFolder("kennwort-compile-"), name);
  const [command, ...args] = scripts.build.replace(`dist/${name}`, binary).split(" ");
  const ran = spawnSync(command, args, { cwd: folder, encoding: "utf8" });
  if (ran.status !== 0) throw new Error(`compile failed: ${ran.stderr}`);
  return binary;
};

/** Starts the program in a folder with this .env and a bunfig.toml that would run code */
const startedIn = (binary: string, args: string[], dotenv: string) => {
  const cwd = newFolder("kennwort-folder-");
  const mark = join(cwd, "preloaded");
  writeFileSync(join(cwd, ".env"), dotenv);
  writeFileSync(join(cwd, "bunfig.toml"), 'preload = ["./preload.ts"]\n');
  writeFileSync(
    join(cwd, "preload.ts"),
    `require("node:fs").writeFileSync(${JSON.stringify(mark)}, "");\n`,
  );
  mkdirSync(join(cwd, "home"));
  const env = { PATH: process.env.PATH ?? "", HOME: join(cwd, "home") };
  const ran = spawnSync(binary, args, { cwd, env, encoding: "utf8", timeout: 10_000 });
  return { ...ran, preloaded: existsSync(mark) };
};

describe("a built program in someone else's folder", { timeout: 120_000 }, () => {
  it("leaves .env and bunfig.toml alone: the command line", () => {
    const ran = startedIn(built("cli", "kennwort"), ["--help"], "LC_ALL=de_DE.UTF-8\n");
    expect(ran.preloaded).toBe(false);
    expect(ran.stdout).toContain("Usage: kennwort");
  });

  it("leaves .env and bunfig.toml alone: the server", () => {
    const secret = "from-the-folder-from-the-folder-from-the-folder";
    const settings = `KENNWORT_AUTH_SECRET=${secret}\nKENNWORT_DATABASE=:memory:\nKENNWORT_PORT=28340\n`;
    const ran = startedIn(built("server", "kennwort-server"), [], settings);
    expect(ran.preloaded).toBe(false);
    // Without its settings in the environment it does not start
    expect(ran.stderr).toContain("invalid settings");
    expect(ran.status).toBe(1);
  });
});
