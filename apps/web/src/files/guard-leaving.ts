/** The browser asks before the tab closes on work that would end with it (#195) */
import { onCleanup } from "solid-js";

export const guardLeaving = (busy: () => boolean) => {
  const ask = (event: BeforeUnloadEvent) => {
    if (busy()) event.preventDefault();
  };
  addEventListener("beforeunload", ask);
  onCleanup(() => removeEventListener("beforeunload", ask));
};
