/**
 * Fails the build when the web app's start file grew past its limit (#275, start-size.ts).
 *
 *   bun scripts/check-start-size.ts dist
 */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { startScripts, startSizeProblem } from "./start-size.ts";

const dist = process.argv[2] ?? "dist";
const scripts = startScripts(readFileSync(join(dist, "index.html"), "utf8"));
const problem = startSizeProblem(scripts.map((path) => statSync(join(dist, path)).size));
if (problem) {
  console.error(problem);
  process.exit(1);
}
