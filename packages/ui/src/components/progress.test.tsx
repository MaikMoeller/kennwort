import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { Progress } from "./progress.tsx";

describe("Progress", () => {
  it("is a progress bar with a name, in the app's colors for every engine", () => {
    const root = document.createElement("div");
    const dispose = render(() => <Progress value={3} max={4} label="Exportieren" />, root);
    flush();
    const bar = root.querySelector("progress") as HTMLProgressElement;
    expect([bar.value, bar.max, bar.getAttribute("aria-label")]).toEqual([3, 4, "Exportieren"]);
    for (const part of ["-webkit-progress-value", "-moz-progress-bar"])
      expect(bar.className).toContain(`[&::${part}]:bg-primary`);
    dispose();
  });
});
