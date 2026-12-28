/**
 * The unlocked device (P-04): takes the pairing link (opened from the QR code or pasted), says what
 * the other device gets, asks for the entry code that device shows and for the passphrase
 * (issue 175), answers with the package, shows the comparison
 * code and admits the device only after the user confirms.
 * An owner may instead choose a certified member and recover that member's access to the device
 * (K-307 part c, P-13): the member lost passphrase and Recovery Key, the owner answers with the
 * member's deposited AK.
 */
import { type Derive, encodeBytes, type MemberView } from "@kennwort/core";
import { Button, Icon, Input, m, PassphraseInput, verbatim } from "@kennwort/ui";
import { ScanQrCode, TriangleExclamationPoint } from "@kennwort/ui/icons";
import { createSignal, Match, onSettled, Show, Switch } from "solid-js";
import { Choice } from "../entries/choice.tsx";
import { loadMembers, type MembersDeps } from "../members/members.ts";
import { personLabel } from "../members/person-name.ts";
import type { Navigation } from "../navigation.ts";
import type { Consent } from "../pairing/consent.ts";
import { type PairingLink, readPairingLink } from "../pairing/link.ts";
import { type AnswerError, answerPairing } from "../pairing/pairing.ts";
import { type QrKind, QrScanDialog } from "../qr/qr-scan-dialog.tsx";
import { type ApproveError, approveMember, confirmRecovery } from "../recovery/approve.ts";
import type { Session } from "../session/session.ts";
import { Card } from "./form.tsx";
import type { PairDeps } from "./pair-page.tsx";

const answerError = (error: AnswerError | ApproveError) =>
  ({
    gone: m.add_error_gone(),
    "other-key": m.add_error_key(),
    unexpected: m.error_unexpected(),
    "no-key": m.add_error_no_key(),
    "no-deposit": m.add_error_no_deposit(),
    refused: m.add_error_refused(),
    "other-server": m.add_error_server(),
    "link-outdated": m.add_error_link_outdated(),
    "wrong-code": m.add_error_code(),
    "wrong-passphrase": m.add_error_passphrase(),
  })[error];

export type AddDeviceDeps = PairDeps & MembersDeps;

/** Members an owner may recover: certified, still in the company, not the owner itself */
const recoverable = (views: MemberView[], me: MemberView | undefined) =>
  me?.role === "owner" && me.status === "certified"
    ? views.filter(
        (v) =>
          v.status === "certified" &&
          v.leftAt == null &&
          encodeBytes(v.accountId) !== encodeBytes(me.accountId),
      )
    : [];

const memberName = (member: MemberView) => personLabel(member) ?? encodeBytes(member.accountId);

type Answered = { link: PairingLink; code: string; member?: MemberView };
type Typed = { text: string; member: MemberView | undefined; consent: Consent };

/** What the other device gets, said before anything is sent (issue 175) */
const Stakes = (props: { member: MemberView | undefined }) => (
  <p
    role="note"
    class="flex items-start gap-2 rounded-xl border border-warning px-3.5 py-2.5 text-[13px]"
  >
    <span class="mt-0.5 text-warning" aria-hidden="true">
      <Icon icon={TriangleExclamationPoint} />
    </span>
    <span>
      {props.member ? m.add_recovery_stakes({ name: memberName(props.member) }) : m.add_stakes()}
    </span>
  </p>
);

const PAIRING: QrKind = {
  accepts: (text) => readPairingLink(text) !== undefined,
  intro: () => m.add_scan_intro(),
  wrong: () => m.add_error_link(),
};

/** Reads the code off the new device here: no camera app opens an address the code names (P-04) */
const ScanButton = (props: { onFound: (link: string) => void }) => {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <Button type="button" class="w-fit" onClick={() => setOpen(true)}>
        <Icon icon={ScanQrCode} /> {m.qr_scan()}
      </Button>
      <Show when={open()}>
        <QrScanDialog
          kind={PAIRING}
          onFound={(link) => {
            props.onFound(link);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      </Show>
    </>
  );
};

/** The link, whose device it is, the code off that device and the passphrase */
const ConnectForm = (props: {
  link: string | undefined;
  /** The address this device is connected to: a page elsewhere is no new device (P-04) */
  server: string;
  members: MemberView[];
  busy: boolean;
  onConnect: (typed: Typed) => void;
}) => {
  const [text, setText] = createSignal(() => props.link ?? "");
  // Empty for this account's own new device, else the member's ID to recover
  const [target, setTarget] = createSignal("");
  const [code, setCode] = createSignal("");
  const [passphrase, setPassphrase] = createSignal("");
  const chosen = () => props.members.find((v) => encodeBytes(v.accountId) === target());
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const consent = { code: code(), passphrase: passphrase() };
    props.onConnect({ text: text(), member: chosen(), consent });
  };
  return (
    <>
      <p class="text-[13px] text-muted-foreground">{m.add_text()}</p>
      <Stakes member={chosen()} />
      <ScanButton onFound={setText} />
      <form class="grid gap-4" onSubmit={submit}>
        <Input
          label={m.add_link()}
          value={text()}
          autocomplete="off"
          {...verbatim}
          onInput={(event) => setText(event.currentTarget.value)}
        />
        <Show when={props.members.length > 0}>
          <Choice
            label={m.add_for()}
            value={target()}
            options={[
              { value: "", label: m.add_for_me() },
              ...props.members.map((v) => ({
                value: encodeBytes(v.accountId),
                label: m.add_for_member({ name: memberName(v) }),
              })),
            ]}
            onChange={setTarget}
          />
        </Show>
        <Input
          label={m.add_code()}
          hint={m.add_code_hint({ server: new URL(props.server).host })}
          value={code()}
          autocomplete="off"
          {...verbatim}
          class="font-mono tracking-widest"
          onInput={(event) => setCode(event.currentTarget.value)}
        />
        <PassphraseInput
          label={m.add_passphrase()}
          hint={m.add_passphrase_hint()}
          value={passphrase()}
          autocomplete="current-password"
          onInput={(event) => setPassphrase(event.currentTarget.value)}
        />
        <Button type="submit" variant="primary" disabled={props.busy}>
          {props.busy ? m.working() : m.add_connect()}
        </Button>
      </form>
    </>
  );
};

/** The comparison code both devices show; only the user's word admits the device */
const CompareStep = (props: {
  shown: Answered;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) => (
  <>
    <p class="text-[13px]">
      {props.shown.member ? m.add_recovery_code_question() : m.add_code_question()}
    </p>
    <p
      translate="no"
      class="text-center font-mono text-3xl tracking-widest tabular-nums"
      data-testid="pairing-code"
    >
      {`${props.shown.code.slice(0, 3)} ${props.shown.code.slice(3)}`}
    </p>
    <div class="flex flex-wrap gap-2">
      <Button variant="primary" disabled={props.busy} onClick={() => props.onConfirm()}>
        {props.busy ? m.working() : props.shown.member ? m.add_recovery_confirm() : m.add_confirm()}
      </Button>
      <Button disabled={props.busy} onClick={() => props.onCancel()}>
        {m.pair_cancel()}
      </Button>
    </div>
  </>
);

export const AddDevicePage = (props: {
  nav: Navigation;
  session: Session;
  api: AddDeviceDeps;
  link?: string | undefined;
  /** Argon2id as F-05 fixes it; only tests pass a lighter one */
  derive?: Derive;
}) => {
  const [members, setMembers] = createSignal<MemberView[]>([]);
  const [answered, setAnswered] = createSignal<Answered>();
  const [done, setDone] = createSignal(false);
  const [error, setError] = createSignal<string>();
  const [busy, setBusy] = createSignal(false);
  // The members an owner may recover, loaded once the page is on screen
  onSettled(() => {
    const opened = props.session.opened();
    if (!opened) return;
    void loadMembers(props.api, opened, props.session.updateState).then((loaded) => {
      if (loaded.ok) setMembers(recoverable(loaded.value.views, loaded.value.me));
    });
  });

  const connect = async ({ text, member, consent }: Typed) => {
    const link = readPairingLink(text);
    if (!link) return setError(m.add_error_link());
    const opened = props.session.opened();
    // The passphrase and this device's Secret Key are the home's, whichever company is on screen
    // (K-605); the own new device gets the home account too, which holds the ways into the others
    const home = props.session.companies.home();
    const secretKey = props.session.device()?.secretKey;
    if (!opened || !home || !secretKey) return setError(m.error_unexpected());
    setBusy(true);
    const result = member
      ? await approveMember(props.api, opened, member, link, {
          ...consent,
          secretKey,
          home,
          ...(props.derive ? { derive: props.derive } : {}),
        })
      : await answerPairing(props.api, home, secretKey, link, consent, props.derive);
    setBusy(false);
    if (!result.ok) return setError(answerError(result.error));
    setError(undefined);
    setAnswered({ link, code: result.code, ...(member ? { member } : {}) });
  };
  const pending = { confirm: false };
  const confirm = async (shown: Answered) => {
    if (pending.confirm) return;
    pending.confirm = true;
    setBusy(true);
    try {
      // The account that answered confirms: the company's for a member, the home for the own device
      const from = shown.member ? props.session.opened() : props.session.companies.home();
      const confirmed =
        from !== undefined &&
        (shown.member
          ? await confirmRecovery(props.api, from, shown.member, shown.link)
          : await props.api.confirmPairing(from.token, shown.link.id));
      if (!confirmed) return setError(m.add_error_gone());
      setDone(true);
    } finally {
      pending.confirm = false;
      setBusy(false);
    }
  };

  return (
    <Card title={m.add_title()} error={error()}>
      <Switch>
        <Match when={done()}>
          <p class="text-[13px]">{answered()?.member ? m.add_recovery_done() : m.add_done()}</p>
          <Button class="w-fit" onClick={() => props.nav.go("/settings")}>
            {m.add_done_back()}
          </Button>
        </Match>
        <Match when={answered()}>
          {(shown) => (
            <CompareStep
              shown={shown()}
              busy={busy()}
              onConfirm={() => confirm(shown())}
              onCancel={() => props.nav.go("/settings")}
            />
          )}
        </Match>
        <Match when={true}>
          <ConnectForm
            server={props.api.server}
            link={props.link}
            members={members()}
            busy={busy()}
            onConnect={(typed) => void connect(typed)}
          />
        </Match>
      </Switch>
    </Card>
  );
};
