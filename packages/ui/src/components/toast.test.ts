import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { createToasts } from "./toast.tsx";

describe("Toasts", () => {
  // #325: only the last copy is on the clipboard, so only its message is true
  it("show one message for a topic, the newest, beside the others", () => {
    const toasts = createToasts();
    toasts.show("Benutzername kopiert", "success", "copy");
    toasts.show("Gespeichert", "success");
    toasts.show("Datei angehängt", "success");
    toasts.show("Passwort kopiert", "success", "copy");
    flush();
    expect(toasts.toasts().map((t) => t.text)).toEqual([
      "Gespeichert",
      "Datei angehängt",
      "Passwort kopiert",
    ]);
  });
});
