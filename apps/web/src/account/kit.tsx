/**
 * The two keys after an account is made (P-01 step 3, P-12): shown once on this device, the user
 * confirms keeping them, next to the company's name and the account ID, before the account is used;
 * the printable PDF holds the same and a QR code for a new device.
 */

import { encodeBytes } from "@kennwort/core";
import { formatRecoveryKey, formatSecretKey } from "@kennwort/crypto";
import { Button, Checkbox, getLocale, Icon, m } from "@kennwort/ui";
import { Download } from "@kennwort/ui/icons";
import { createSignal, Show, untrack } from "solid-js";
import { createKitCompany } from "../companies/company-name.ts";
import { kitPdf } from "../kit/kit-pdf.ts";
import { saveFile } from "../kit/save.ts";
import type { Navigation } from "../navigation.ts";
import type { NewKeys, Session } from "../session/session.ts";
import { Card } from "./form.tsx";

/** The printable kit for these keys, in the language the app speaks */
const savePdf = (keys: NewKeys, company: string | undefined) =>
  saveFile(
    kitPdf({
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
        secretKey: m.kit_secret_key(),
        recoveryKey: m.kit_recovery_key(),
        created: m.kit_created(),
        qr: m.kit_qr(),
        keep: m.kit_keep(),
      },
    }),
    "kennwort-recovery-kit.pdf",
    "application/pdf",
  );

/** `company`: the signed name of the company (company-name.ts, #178); no line while not known */
type KitProps = { keys: NewKeys; company: string | undefined; onDone: () => void };

/** The kit's keys, the PDF and the confirmation, on whatever the page puts them */
export const KitContent = (props: KitProps) => {
  const [saved, setSaved] = createSignal(false);
  return (
    <>
      <p class="text-[13px] text-muted-foreground">{m.kit_text()}</p>
      <dl class="grid gap-3">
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
        <div class="grid gap-1">
          <dt class="text-xs font-medium">{m.unlock_account()}</dt>
          <dd
            class="rounded-lg bg-muted px-3 py-2 font-mono text-[13px] break-all"
            data-testid="account-id"
          >
            {encodeBytes(props.keys.accountId)}
          </dd>
        </div>
        <div class="grid gap-1">
          <dt class="text-xs font-medium">{m.kit_secret_key()}</dt>
          <dd
            class="rounded-lg bg-muted px-3 py-2 font-mono text-[13px] break-all"
            data-testid="secret-key"
          >
            {formatSecretKey(props.keys.secretKey)}
          </dd>
        </div>
        <div class="grid gap-1">
          <dt class="text-xs font-medium">{m.kit_recovery_key()}</dt>
          <dd
            class="rounded-lg bg-muted px-3 py-2 font-mono text-[13px] break-all"
            data-testid="recovery-key"
          >
            {formatRecoveryKey(props.keys.recoveryKey)}
          </dd>
        </div>
      </dl>
      <Button class="w-fit" onClick={() => savePdf(props.keys, props.company)}>
        <Icon icon={Download} /> {m.kit_download()}
      </Button>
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
