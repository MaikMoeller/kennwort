// @vitest-environment node
import { describe, expect, it } from "vitest";
import { START_LIMIT, startScripts, startSizeProblem } from "./start-size.ts";

const html = `<!doctype html><head>
  <script type="module" crossorigin src="/assets/index-a.js"></script>
  <link rel="modulepreload" crossorigin href="/assets/shared-b.js">
  <link rel="stylesheet" crossorigin href="/assets/index-c.css">
  <link rel="icon" href="/icons/icon.svg" /></head>`;

describe("the size of the start file (#275)", () => {
  it("counts the scripts of the page and what they import at once", () => {
    expect(startScripts(html)).toEqual(["/assets/index-a.js", "/assets/shared-b.js"]);
  });

  it("allows up to the limit, over all scripts together", () => {
    expect(startSizeProblem([START_LIMIT - 1, 1])).toBeUndefined();
    expect(startSizeProblem([START_LIMIT, 1])).toContain("1,000,001 bytes");
  });

  it("fails without a script: then it measured nothing", () => {
    expect(startScripts("<!doctype html>")).toEqual([]);
    expect(startSizeProblem([])).toContain("no script");
  });
});
