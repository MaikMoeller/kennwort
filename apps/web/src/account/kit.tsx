/**
 * The two keys after an account is made (P-01 step 3, P-12): shown once on this device, each with
 * what it is for (#192); the user confirms keeping them, next to the company's name and the account
 * ID, before the account is used. The PDF and the printed sheet hold the same and a QR code for a
 * new device.
 */

import { encodeBytes } from "@kennwort/core";
import { formatRecoveryKey, formatSecretKey } from "@kennwort/crypto";
import { Button, Checkbox, getLocale, Icon, m } from "@kennwort/ui";
import { Download, Printer } from "@kennwort/ui/icons";
import { createSignal, Show, untrack } from "solid-js";
import { createKitCompany } from "../companies/company-name.ts";
import { type KitContent as KitData, kitPdf } from "../kit/kit-pdf.ts";
import { canPrint, KitSheet } from "../kit/kit-sheet.tsx";
import { saveFile } from "../kit/save.ts";
import type { Navigation } from "../navigation.ts";
import type { NewKeys, Session } from "../session/session.ts";
import { Card } from "./form.tsx";

/** The kit for these keys, in the language the app speaks */
const kitOf = (keys: NewKeys, company: string | undefined): KitData => ({
  company,
  server: location.origin,
  accountId: encodeBytes(keys.accountId),
  secretKey: formatSecretKey(keys.secretKey),
  recoveryKey: formatRecoveryKey(keys.recoveryKey),
  created: new Date().toLocaleDateString(getLocale()),
  texts: {
    title: m.kit_pdf_title(),
    intro: m.kit_text(),
    company: m.kit_company(),
    server: m.kit_server(),
    account: m.unlock_account(),
    accountFor: m.kit_account_for(),
    secretKey: m.kit_secret_key(),
    secretKeyFor: m.kit_secret_key_for(),
    recoveryKey: m.kit_recovery_key(),
    recoveryKeyFor: m.kit_recovery_key_for(),
    created: m.kit_created(),
    qr: m.kit_qr(),
    keep: m.kit_keep(),
  },
});

/** One value of the kit: its name, what it is for, and the value to write down */
const KitValue = (props: { label: string; purpose: string; value: string; testid: string }) => (
  <div class="grid gap-1">
    <dt class="text-xs font-medium">{props.label}</dt>
    <dd class="text-xs text-muted-foreground">{props.purpose}</dd>
    <dd
      class="rounded-lg bg-muted px-3 py-2 font-mono text-[13px] break-all"
      translate="no"
      data-testid={props.testid}
    >
      {props.value}
    </dd>
  </div>
);

/** On paper and as a file: both hold exactly the kit */
const KitButtons = (props: { kit: KitData; print: (() => void) | undefined }) => (
  <div class="flex flex-wrap gap-2">
    <Show when={canPrint(import.meta.env.MODE)}>
      <Button class="h-11 md:h-8" onClick={() => (props.print ?? print)()}>
        <Icon icon={Printer} /> {m.kit_print()}
      </Button>
    </Show>
    <Button
      class="h-11 md:h-8"
      onClick={() => saveFile(kitPdf(props.kit), m.kit_file(), "application/pdf")}
    >
      <Icon icon={Download} /> {m.kit_download()}
    </Button>
  </div>
);

type KitProps = {
  keys: NewKeys;
  /** The signed name of the company (company-name.ts, #178); no line while not known */
  company: string | undefined;
  onDone: () => void;
  /** The browser's print dialog; tests pass their own */
  print?: () => void;
};

/** The kit's keys, printing, the PDF and the confirmation, on whatever the page puts them */
export const KitContent = (props: KitProps) => {
  const [saved, setSaved] = createSignal(false);
  const kit = () => kitOf(props.keys, props.company);
  return (
    <>
      <p class="text-[13px] text-muted-foreground">
        {m.kit_text()} {m.kit_once()}
      </p>
      <dl class="grid gap-4">
        <Show when={props.company}>
          {(company) => (
            <div class="grid gap-1">
              <dt class="text-xs font-medium">{m.kit_company()}</dt>
              <dd class="wrap-anywhere" data-testid="kit-company">
                {company()}
              </dd>
            </div>
          )}
        </Show>
        <KitValue
          label={m.unlock_account()}
          purpose={m.kit_account_for()}
          value={kit().accountId}
          testid="account-id"
        />
        <KitValue
          label={m.kit_secret_key()}
          purpose={m.kit_secret_key_for()}
          value={kit().secretKey}
          testid="secret-key"
        />
        <KitValue
          label={m.kit_recovery_key()}
          purpose={m.kit_recovery_key_for()}
          value={kit().recoveryKey}
          testid="recovery-key"
        />
      </dl>
      <KitButtons kit={kit()} print={props.print} />
      <KitSheet kit={kit()} />
      <label class="flex items-start gap-2 text-[13px]">
        <Checkbox checked={saved()} onChange={(event) => setSaved(event.currentTarget.checked)} />
        {m.kit_saved()}
      </label>
      <Button variant="primary" disabled={!saved()} onClick={() => props.onDone()}>
        {m.kit_continue()}
      </Button>
    </>
  );
};

export const Kit = (props: KitProps) => (
  <Card title={m.kit_title()}>
    <KitContent keys={props.keys} company={props.company} onDone={props.onDone} />
  </Card>
);

/** The kit of a just made or recovered account that is open now; then on to its entries */
export const MadeKit = (props: { keys: NewKeys; session: Session; nav: Navigation }) => {
  const company = createKitCompany(untrack(() => props.session));
  return <Kit keys={props.keys} company={company()} onDone={() => props.nav.go("/entries")} />;
};
