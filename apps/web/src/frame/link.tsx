/** A link inside the app: a real <a href> (open in new tab works), navigated without reload */
import type { JSX } from "@solidjs/web";
import { onSettled } from "solid-js";
import { isPlainClick, type Navigation } from "../navigation.ts";

export type LinkProps = {
  nav: Navigation;
  href: string;
  current?: boolean;
  class?: string;
  label?: string;
  /** The id of the text that describes the link, such as a row's help */
  describedBy?: string;
  /** A name for the link: whoever leaves the page by it and goes back finds the focus on it again */
  returnFocus?: string;
  children: JSX.Element;
};

export const Link = (props: LinkProps) => {
  const refs: { link?: HTMLAnchorElement } = {};
  onSettled(() => {
    // Not when the focus is somewhere already: it would be taken from where someone types
    if (props.returnFocus && props.nav.returnedTo(props.returnFocus))
      if (document.activeElement === document.body) refs.link?.focus();
  });
  return (
    <a
      ref={(el) => {
        refs.link = el;
      }}
      href={props.href}
      class={props.class}
      aria-label={props.label}
      aria-describedby={props.describedBy}
      aria-current={props.current ? "page" : undefined}
      onClick={(event) => {
        if (!isPlainClick(event)) return;
        event.preventDefault();
        if (props.returnFocus) props.nav.leaveBy(props.returnFocus);
        props.nav.go(props.href);
      }}
    >
      {props.children}
    </a>
  );
};
