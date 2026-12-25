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
import { createMemo, createSignal, Show, untrack } from "solid-js";
import { alertClass } from "../blocks/blocks.tsx";
import { companyName } from "../companies/company-name.ts";
import { type KitContent as KitData, kitPdf } from "../kit/kit-pdf.ts";
import { canPrint, KitSheet } from "../kit/kit-sheet.tsx";
import { saveFile } from "../kit/save.ts";
import type { Navigation } from "../navigation.ts";
import { ownServer } from "../own-server.ts";
import type { NewKeys, Session } from "../session/session.ts";
import { Card } from "./form.tsx";

/** The kit for these keys, in the language the app speaks */
const kitOf = (keys: NewKeys, company: string | undefined): KitData => ({
  company,
  server: ownServer(),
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
  /** On from the kit; without it the page still waits for the server and offers only to keep it */
  onDone: (() => void) | undefined;
  /** Back to try once more, for a kit the server did not confirm (#322); only once it is kept */
  onRetry?: (() => void) | undefined;
  /** Whether this device keeps the Secret Key: without it only the kit opens the account again */
  remembered: boolean;
  /** The browser's print dialog; tests pass their own */
  print?: () => void;
};

/** Whether the device kept these keys; a full or closed storage does not (session/device.ts) */
export const isRemembered = (session: Pick<Session, "device">, keys: NewKeys) => {
  const device = session.device();
  return (
    device?.accountId === encodeBytes(keys.accountId) &&
    formatSecretKey(device.secretKey) === formatSecretKey(keys.secretKey)
  );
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
      <Show when={!props.remembered}>
        <p role="alert" class={alertClass}>
          {m.kit_not_remembered()}
        </p>
      </Show>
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
      <Show when={props.onDone}>
        <label class="flex items-start gap-2 text-[13px]">
          <Checkbox checked={saved()} onChange={(event) => setSaved(event.currentTarget.checked)} />
          {m.kit_saved()}
        </label>
        <Button variant="primary" disabled={!saved()} onClick={() => props.onDone?.()}>
          {m.kit_continue()}
        </Button>
        <Show when={props.onRetry}>
          <Button disabled={!saved()} onClick={() => props.onRetry?.()}>
            {m.recover_retry()}
          </Button>
        </Show>
      </Show>
    </>
  );
};

/**
 * Whether the account these keys belong to is still unlocked. Once it locked this stays false: the
 * same account unlocked again has a new copy of AK, so nothing brings the kit back
 */
const createStillOpen = (session: Pick<Session, "opened">) => {
  const own = untrack(() => session.opened()?.accountKey);
  return createMemo(() => own !== undefined && session.opened()?.accountKey === own);
};

type AfterLock = {
  /** Someone who joined and nobody confirmed yet: new keys only after that (P-12) */
  joined?: boolean | undefined;
  onUnlock: () => void;
};

/** In the kit's place after a lock: where the person gets another one (P-12) */
const LockedKit = (props: AfterLock & { remembered: boolean }) => (
  <Card title={m.kit_locked_title()}>
    <p class="text-[13px]">
      {!props.remembered
        ? m.kit_locked_forgotten()
        : props.joined
          ? m.kit_locked_joined()
          : m.kit_locked_text()}
    </p>
    <Button variant="primary" class="w-fit" onClick={() => props.onUnlock()}>
      {m.unlock_submit()}
    </Button>
  </Card>
);

/** The kit of the account open now; locking takes it off the page and out of the printed sheet */
export const Kit = (
  props: Omit<KitProps, "remembered"> &
    AfterLock & {
      session: Pick<Session, "opened" | "device">;
      /** Something to read before the keys are kept, such as another company than the link said */
      warning?: string | undefined;
    },
) => {
  const open = createStillOpen(untrack(() => props.session));
  const remembered = () => isRemembered(props.session, props.keys);
  return (
    <Show
      when={open()}
      fallback={
        <LockedKit remembered={remembered()} joined={props.joined} onUnlock={props.onUnlock} />
      }
    >
      <Card title={m.kit_title()} error={props.warning}>
        <KitContent
          keys={props.keys}
          company={props.company}
          remembered={remembered()}
          onDone={props.onDone}
        />
      </Card>
    </Show>
  );
};

/** The kit of a just made or recovered account that is open now; then on to its entries */
export const MadeKit = (props: { keys: NewKeys; session: Session; nav: Navigation }) => {
  const toEntries = () => props.nav.go("/entries");
  return (
    <Kit
      keys={props.keys}
      session={props.session}
      company={companyName(props.session)}
      onDone={toEntries}
      onUnlock={toEntries}
    />
  );
};
