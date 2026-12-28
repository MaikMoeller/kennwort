/**
 * One field in the entry form (K-306 part 2), by its kind: a secret as a password field with an
 * eye to show and hide it (and the generator for passwords and passphrases, issue 199), a TOTP key
 * with a QR scan, long text in a text area; the owner's own fields also with their name and kind,
 * and a way to remove them
 */

import {
  CUSTOM_KINDS,
  type FieldKindChoice,
  kindLabel,
} from "@kennwort/client/entries/entry-types.ts";
import { EXPIRES_FIELD, parseTotp } from "@kennwort/core";
import { Icon, IconButton, Input, m, TextArea } from "@kennwort/ui";
import { Eye, EyeOff, ScanQrCode, Trash2, WandSparkles } from "@kennwort/ui/icons";
import { createSignal, Show } from "solid-js";
import { QrScanDialog } from "../qr/qr-scan-dialog.tsx";
import { Choice } from "./choice.tsx";
import type { InputField } from "./entry-input.ts";
import { createFieldGenerator, GeneratorOptions } from "./field-generator.tsx";

const GENERATED = new Set(["password", "passphrase"]);

/** What to paste into a TOTP field, or that what was pasted makes no codes */
const totpHint = (value: string) =>
  value.trim() === "" || parseTotp(value).ok ? m.totp_hint() : m.totp_invalid();
// A TOTP key is as secret as a password; the detail shows its codes, never the key
const SECRETS = new Set(["secret", "totp"]);
// No type="url" for an address: the browser would refuse „sparkasse.de“, which counts as https (#325)
const inputType = { email: "email" } as const;
/** „Läuft ab am“ (#193) is picked as a date, which the browser hands over as YYYY-MM-DD */
const plainType = (field: InputField) =>
  field.id === EXPIRES_FIELD ? "date" : (inputType[field.kind as keyof typeof inputType] ?? "text");

/** A touch target of 44 px on a phone (DESIGN.md), the size of the fields beside it */
const sideButtonClass = "size-11 md:size-8";

/** Fills a TOTP field from the service's setup QR code (K-306 part 4b) */
const ScanButton = (props: { onValue: (value: string) => void }) => {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <IconButton
        type="button"
        class={sideButtonClass}
        label={m.qr_scan()}
        onClick={() => setOpen(true)}
      >
        <Icon icon={ScanQrCode} />
      </IconButton>
      <Show when={open()}>
        <QrScanDialog
          onFound={(link) => {
            props.onValue(link);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      </Show>
    </>
  );
};

export const FieldValue = (props: {
  field: InputField;
  label: string;
  onValue: (value: string) => void;
}) => {
  const [revealed, setRevealed] = createSignal(false);
  // What the wand made is there to see, never a password nobody has read
  const generator = createFieldGenerator((value) => {
    setRevealed(true);
    props.onValue(value);
  });
  const secret = () => SECRETS.has(props.field.kind);
  /** Typed exactly as it is: no spell check, no capital first letter */
  const verbatim = () =>
    secret() ||
    props.field.kind === "url" ||
    props.field.kind === "email" ||
    props.field.id === "username";
  return (
    <Show
      when={props.field.kind !== "note"}
      fallback={
        <TextArea
          label={props.label}
          value={props.field.value}
          onInput={(event) => props.onValue(event.currentTarget.value)}
        />
      }
    >
      <div class="grid gap-2">
        <div class="flex items-end gap-2">
          <div class="grid flex-1">
            <Input
              label={props.label}
              type={secret() ? (revealed() ? "text" : "password") : plainType(props.field)}
              inputmode={props.field.kind === "url" ? "url" : undefined}
              // A longer year would be no day (isDay) and stored without a reminder
              max={props.field.id === EXPIRES_FIELD ? "9999-12-31" : undefined}
              autocomplete={secret() ? "new-password" : "off"}
              // The string: Solid leaves the attribute out for `false`, and a shown secret is a text field
              // the browser would check the spelling of
              spellcheck={verbatim() ? "false" : undefined}
              autocapitalize={verbatim() ? "off" : undefined}
              autocorrect={verbatim() ? "off" : undefined}
              translate={secret() ? "no" : undefined}
              class={secret() && revealed() ? "font-mono" : undefined}
              value={props.field.value}
              onInput={(event) => props.onValue(event.currentTarget.value)}
              hint={props.field.kind === "totp" ? totpHint(props.field.value) : undefined}
            />
          </div>
          <Show when={secret()}>
            <IconButton
              type="button"
              class={sideButtonClass}
              label={
                revealed()
                  ? m.field_hide({ field: props.label })
                  : m.field_reveal({ field: props.label })
              }
              aria-pressed={revealed() ? "true" : "false"}
              onClick={() => setRevealed(!revealed())}
            >
              <Icon icon={revealed() ? EyeOff : Eye} />
            </IconButton>
          </Show>
          <Show when={props.field.kind === "totp"}>
            <ScanButton onValue={props.onValue} />
          </Show>
          <Show when={props.field.kind === "secret" && GENERATED.has(props.field.id)}>
            <IconButton
              type="button"
              class={sideButtonClass}
              label={m.entry_editor_generate_for({ field: props.label })}
              onClick={() => generator.make()}
            >
              <Icon icon={WandSparkles} />
            </IconButton>
          </Show>
        </div>
        <GeneratorOptions generator={generator} field={props.label} />
      </div>
    </Show>
  );
};

/** An own field: its name and kind, then its value; a kind this app does not offer stays as it is */
export const OwnField = (props: {
  field: InputField;
  onChange: (field: InputField) => void;
  onRemove: () => void;
}) => (
  <fieldset class="grid gap-2">
    <legend class="sr-only">{props.field.name.trim() || m.entry_editor_field_name()}</legend>
    <div class="flex items-end gap-2">
      <div class="grid flex-1">
        <Input
          label={m.entry_editor_field_name()}
          autocomplete="off"
          value={props.field.name}
          onInput={(event) => props.onChange({ ...props.field, name: event.currentTarget.value })}
        />
      </div>
      <Show when={CUSTOM_KINDS.includes(props.field.kind as FieldKindChoice)}>
        <Choice
          label={m.entry_editor_field_kind()}
          value={props.field.kind}
          options={CUSTOM_KINDS.map((k) => ({ value: k, label: kindLabel(k) }))}
          onChange={(kind) => props.onChange({ ...props.field, kind: kind as FieldKindChoice })}
        />
      </Show>
      <IconButton
        type="button"
        class={sideButtonClass}
        label={
          props.field.name.trim()
            ? m.entry_editor_remove_field({ name: props.field.name })
            : m.entry_editor_remove_unnamed()
        }
        onClick={() => props.onRemove()}
      >
        <Icon icon={Trash2} />
      </IconButton>
    </div>
    <FieldValue
      field={props.field}
      label={props.field.name || kindLabel(props.field.kind)}
      onValue={(value) => props.onChange({ ...props.field, value })}
    />
  </fieldset>
);
