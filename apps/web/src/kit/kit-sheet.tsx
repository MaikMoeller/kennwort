/**
 * The recovery kit as the printer gets it (#192): the same content as the PDF (kit-pdf.ts), outside
 * the app and off the screen (print.css), so „Drucken“ and the browser's own print command put
 * nothing else on the paper. The keys stand only in this element, never in the title or the address.
 */
import { Portal } from "@solidjs/web";
import { For, Show } from "solid-js";
import { qrPath } from "../pairing/qr.ts";
import { deviceLink, type KitContent, kitFields } from "./kit-pdf.ts";
import "../print.css";
import "./kit-sheet.css";

/** Android's and iOS's webview have no print dialog for the mobile app (wry); browsers do */
export const canPrint = (mode: string) => mode !== "mobile";

const KitQr = (props: { kit: KitContent }) => {
  const qr = () => qrPath(deviceLink(props.kit.server, props.kit.accountId, props.kit.secretKey));
  return (
    <svg viewBox={`0 0 ${qr().size} ${qr().size}`} shape-rendering="crispEdges" aria-hidden="true">
      <path d={qr().d} fill="#000" />
    </svg>
  );
};

export const KitSheet = (props: { kit: KitContent }) => (
  <Portal mount={document.body}>
    <div class="kennwort-print">
      <article class="kennwort-kit" translate="no">
        <h1>{props.kit.texts.title}</h1>
        <p>{props.kit.texts.intro}</p>
        <dl>
          <For each={kitFields(props.kit)}>
            {(field) => (
              <div>
                <dt>{field.label}</dt>
                <Show when={field.purpose}>{(purpose) => <dd>{purpose()}</dd>}</Show>
                <dd class="kennwort-kit-value">{field.value}</dd>
              </div>
            )}
          </For>
        </dl>
        <KitQr kit={props.kit} />
        <p>{props.kit.texts.qr}</p>
        <p>{props.kit.texts.keep}</p>
      </article>
    </div>
  </Portal>
);
