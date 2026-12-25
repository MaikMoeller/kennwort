/**
 * What the automatic lock cut short (P-03, #195): an export or an import with files takes long, and
 * the lock ends it with everything else that is open. So may a save (P-03), and it takes a new
 * recovery kit off the page (P-12). What comes back after unlocking says so. Over the lock only numbers are kept, and whose they are; no name, no content.
 */
import { createSignal } from "solid-js";

/** What was cut short; finished: how many entries were through, of how many; an export is whole or not there at all */
export type Cut = { kind: "export" | "import" | "save" | "kit"; finished: number; total: number };

export const createCutShort = () => {
  const [kept, setKept] = createSignal<(Cut & { account: string }) | undefined>();
  return {
    /** What was cut short of this kind for this account */
    of: (account: string, kind: Cut["kind"]): Cut | undefined => {
      const cut = kept();
      return cut?.account === account && cut.kind === kind ? cut : undefined;
    },
    keep: (account: string, cut: Cut) => {
      setKept({ ...cut, account });
    },
    /** Of this account only: another one's page may be left first (several companies) */
    clear: (account: string) => {
      setKept((cut) => (cut?.account === account ? undefined : cut));
    },
  };
};

export type CutShort = ReturnType<typeof createCutShort>;
