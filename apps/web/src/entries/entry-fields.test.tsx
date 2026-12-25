import { setLocale } from "@kennwort/ui";
import { readSettings } from "@kennwort/ui/generator/settings.ts";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { FieldValue, OwnField } from "./entry-fields.tsx";
import { type InputField, newInput } from "./entry-input.ts";

// Issue 199: a secret typed into the form can be shown and hidden again, and a generated password
// shows itself, with the generator's options right under the field
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
  localStorage.clear();
});

const field = (part: Partial<InputField>): InputField => ({
  id: "password",
  name: "Passwort",
  value: "",
  kind: "secret",
  own: false,
  added: false,
  ...part,
});

const shownField = (start: InputField) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  const values: string[] = [];
  dispose = render(() => {
    const [now, setNow] = createSignal(start);
    return (
      <FieldValue
        field={now()}
        label={start.name}
        onValue={(value) => {
          values.push(value);
          setNow({ ...start, value });
        }}
      />
    );
  }, root);
  flush();
  const input = () => root.querySelector("input:not([type=range], [type=checkbox], [type=number])");
  const button = (label: string) =>
    root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const press = (label: string) => {
    button(label)?.click();
    flush();
  };
  return { root, values, input: () => input() as HTMLInputElement, button, press };
};

describe("a secret field in the entry form", () => {
  it("hides what is typed until „aufdecken“, and hides it again", () => {
    const f = shownField(field({ value: "Rohr-Ventil-2026!" }));
    expect(f.input().type).toBe("password");
    expect(f.button("Passwort aufdecken")?.getAttribute("aria-pressed")).toBe("false");
    f.press("Passwort aufdecken");
    expect(f.input().type).toBe("text");
    expect(f.input().value).toBe("Rohr-Ventil-2026!");
    expect(f.input().getAttribute("translate")).toBe("no");
    expect(f.button("Passwort verdecken")?.getAttribute("aria-pressed")).toBe("true");
    f.press("Passwort verdecken");
    expect(f.input().type).toBe("password");
  });

  // Shown, the field is a text field: only these attributes keep the browser from checking the
  // spelling of a password (in some browsers with a service on the net) or remembering it
  it("keeps a shown secret from the browser's spell check and its memory of forms", () => {
    const f = shownField(field({ value: "Rohr-Ventil-2026!" }));
    f.press("Passwort aufdecken");
    expect(f.input().type).toBe("text");
    expect(f.input().getAttribute("spellcheck")).toBe("false");
    expect(f.input().getAttribute("autocapitalize")).toBe("off");
    expect(f.input().getAttribute("autocomplete")).toBe("new-password");
  });

  it("offers the eye for a TOTP key and an own secret, not for plain text", () => {
    const totp = shownField(field({ id: "totp", name: "Einmalcode", kind: "totp" }));
    expect(totp.button("Einmalcode aufdecken")).not.toBeNull();
    dispose();
    const pin = shownField(field({ id: "c-1", name: "PIN", own: true }));
    expect(pin.button("PIN aufdecken")).not.toBeNull();
    // An own secret is typed or pasted, not generated
    expect(pin.button("PIN erzeugen")).toBeNull();
    dispose();
    const user = shownField(field({ id: "username", name: "Benutzername", kind: "text" }));
    expect(user.root.querySelectorAll("button")).toHaveLength(0);
  });

  it("takes an address without https, as typed (#325)", () => {
    const f = shownField(field({ id: "website", name: "Website", kind: "url" }));
    const input = f.input() as HTMLInputElement;
    input.value = "sparkasse.de";
    expect(input.checkValidity()).toBe(true);
    expect([input.type, input.getAttribute("inputmode")]).toEqual(["text", "url"]);
  });

  it("shows a generated password at once, with its length and kinds of characters", () => {
    const f = shownField(field({}));
    expect(f.root.querySelector("input[type=range]")).toBeNull();
    f.press("Passwort erzeugen");
    expect(f.values).toHaveLength(1);
    expect(f.values[0]).toHaveLength(20);
    expect(f.input().type).toBe("text");
    expect(f.input().value).toBe(f.values[0]);
    expect(f.root.textContent).toContain("Länge: 20 Zeichen");
    expect(f.root.textContent).toContain("Ziffern (0–9)");
    expect(f.root.textContent).toContain("Sonderzeichen");
    // Still to hide, like any secret
    f.press("Passwort verdecken");
    expect(f.input().type).toBe("password");
  });

  it("makes the password anew when an option changes, and remembers the option", () => {
    const f = shownField(field({}));
    f.press("Passwort erzeugen");
    const range = f.root.querySelector("input[type=range]") as HTMLInputElement;
    range.value = "32";
    range.dispatchEvent(new InputEvent("input", { bubbles: true }));
    flush();
    expect(f.values.at(-1)).toHaveLength(32);
    expect(f.input().value).toBe(f.values.at(-1));
    expect(f.root.textContent).toContain("Länge: 32 Zeichen");
    expect(readSettings(localStorage).password.length).toBe(32);
    const symbols = [...f.root.querySelectorAll("label")]
      .find((label) => label.textContent?.startsWith("Sonderzeichen"))
      ?.querySelector("input") as HTMLInputElement;
    symbols.click();
    flush();
    expect(f.values.at(-1)).toMatch(/^[a-zA-Z0-9]{32}$/);
  });

  // DESIGN.md: icon buttons beside fields are 44 px on a phone, the bin of an own field too
  it("gives the bin of an own field the touch target of the buttons beside it", () => {
    setLocale("de", { reload: false });
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <OwnField
          field={field({ id: "c-1", name: "PIN", own: true })}
          onChange={() => {}}
          onRemove={() => {}}
        />
      ),
      root,
    );
    flush();
    const sizes = [...root.querySelectorAll<HTMLButtonElement>("button[aria-label]")].map(
      (button) => [button.getAttribute("aria-label"), button.classList.contains("size-11")],
    );
    expect(sizes).toEqual([
      ["PIN entfernen", true],
      ["PIN aufdecken", true],
    ]);
  });
});

// #193: „Läuft ab am“ is picked as a date; the browser hands the day over as YYYY-MM-DD
const inputOf = (start: InputField, onValue: (value: string) => void = () => {}) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(() => <FieldValue field={start} label={start.name} onValue={onValue} />, root);
  flush();
  return root.querySelector("input") as HTMLInputElement;
};

describe("the expiry field in the editor", () => {
  // Named in the app's language when the dialog starts, so only after the locale is set
  const expiresField = () => {
    setLocale("de", { reload: false });
    return newInput("login").fields.find((f) => f.id === "expires") as InputField;
  };

  it("is a date input that gives the day and, cleared, nothing", () => {
    const values: string[] = [];
    const input = inputOf({ ...expiresField(), value: "2027-01-31" }, (value) =>
      values.push(value),
    );
    expect(input.type).toBe("date");
    expect(input.value).toBe("2027-01-31");
    expect(input.labels?.[0]?.textContent).toContain("Läuft ab am");
    input.value = "2027-02-28";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(values).toEqual(["2027-02-28", ""]);
  });

  // Review of #193: a browser that takes six digits for the year would store a text that is no day
  it("takes no year beyond 9999, which would be stored without a reminder", () => {
    expect(inputOf(expiresField()).max).toBe("9999-12-31");
  });

  it("leaves other fields as they are", () => {
    const username = newInput("login").fields[0] as InputField;
    expect(inputOf(username).type).toBe("text");
    expect(inputOf(username).max).toBe("");
  });
});

it("keeps a shown secret from the browser's autocorrect", () => {
  const f = shownField(field({ value: "Rohr-Ventil-2026!" }));
  f.press("Passwort aufdecken");
  expect(f.input().getAttribute("autocorrect")).toBe("off");
});
