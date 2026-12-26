/**
 * What a new device shows until the other one answered (P-04, P-13): the QR code with the pairing
 * link, the link itself to paste, and the entry code the person types on the unlocked device before
 * that wraps anything (issue 175).
 */
import { m } from "@kennwort/ui";
import { ownPage } from "../own-server.ts";
import { pairingLink } from "./link.ts";
import { entryCode, type NewDevicePairing } from "./pairing.ts";
import { QrCode } from "./qr-code.tsx";

export const LinkStep = (props: { text: string; pairing: NewDevicePairing }) => {
  const link = () => pairingLink(props.pairing.link, ownPage());
  const code = () => entryCode(props.pairing);
  return (
    <>
      <p class="text-[13px] text-muted-foreground">{props.text}</p>
      <div class="grid place-items-center">
        <QrCode text={link()} label={m.pair_qr_label()} />
      </div>
      <p class="font-mono text-xs break-all text-muted-foreground" data-testid="pairing-link">
        {link()}
      </p>
      <div class="grid gap-1 text-center">
        <p class="text-xs font-medium">{m.pair_entry_label()}</p>
        <p class="font-mono text-xl tracking-widest" data-testid="entry-code">
          {code().match(/.{4}/g)?.join(" ")}
        </p>
        <p class="text-xs text-muted-foreground">{m.pair_entry_text()}</p>
      </div>
    </>
  );
};
