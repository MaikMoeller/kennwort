/**
 * The step after the vendor (K-501): which of the vendor's exports it is, where there are several,
 * and then the file, the QR codes or the encrypted file with its password.
 */
import { m } from "@kennwort/ui";
import { Match, Show, Switch } from "solid-js";
import { Choice } from "../entries/choice.tsx";
import { QrStep } from "./import-qr.tsx";
import { FileStep } from "./import-steps.tsx";
import { type UnlockRequest, UnlockStep } from "./import-unlock.tsx";
import { formatsBeside, isLocked, isQr, type VendorChoice } from "./vendors.ts";

export type ChosenSource = {
  choice: VendorChoice;
  busy?: boolean;
  error?: string;
  /** A file the file step found password-protected: the unlock step asks for its password */
  locked?: File | undefined;
};

/** The vendor's exports to choose from; most vendors have only one */
const FormatChoice = (props: {
  source: ChosenSource;
  onChoose: (choice: VendorChoice) => void;
}) => {
  const formats = () => formatsBeside(props.source.choice);
  return (
    <Show when={formats().length > 1}>
      <Choice
        label={m.import_format()}
        value={props.source.choice.id}
        disabled={props.source.busy}
        options={formats().map((format) => ({ value: format.id, label: format.label() }))}
        onChange={(id) => {
          const chosen = formats().find((format) => format.id === id);
          if (chosen) props.onChoose(chosen);
        }}
      />
    </Show>
  );
};

export const SourceStep = (props: {
  source: ChosenSource;
  onChoose: (choice: VendorChoice) => void;
  onFile: (file: File) => void;
  onLinks: (text: string) => void;
  onUnlock: (request: UnlockRequest) => void;
  onBack: () => void;
}) => {
  const shared = () => ({
    choice: props.source.choice,
    busy: props.source.busy ?? false,
    error: props.source.error,
    onBack: props.onBack,
  });
  return (
    <div class="grid gap-4">
      <FormatChoice source={props.source} onChoose={props.onChoose} />
      <Switch fallback={<FileStep {...shared()} onFile={props.onFile} />}>
        <Match when={isQr(props.source.choice)}>
          <QrStep {...shared()} onLinks={props.onLinks} />
        </Match>
        <Match when={isLocked(props.source.choice) || props.source.locked}>
          <UnlockStep {...shared()} file={props.source.locked} onUnlock={props.onUnlock} />
        </Match>
      </Switch>
    </div>
  );
};
