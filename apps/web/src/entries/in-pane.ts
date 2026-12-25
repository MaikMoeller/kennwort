import type { Navigation } from "../navigation.ts";

/** Opens the editor where it lives, in the entry pane, from any page (the mobile autofill) */
export const inPane =
  <T>(nav: Navigation, open: (value: T) => void) =>
  (value: T) => {
    open(value);
    if (nav.route().page !== "entries") nav.go("/entries");
  };
