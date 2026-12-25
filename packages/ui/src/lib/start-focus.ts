/**
 * Puts the cursor where someone types first, once the screen is there (#325): into the first empty
 * field inside the element, else the first one. Only with a mouse: on a touch screen the focus
 * would open the keyboard over the page (#164).
 *
 *   <form ref={createStartFocus()}>
 */
import { onSettled } from "solid-js";

export const createStartFocus = () => {
  const here: { element?: HTMLElement } = {};
  onSettled(() => {
    if (!matchMedia("(hover: hover)").matches) return;
    const fields = [...(here.element?.querySelectorAll("input") ?? [])];
    (fields.find((field) => field.value === "") ?? fields[0])?.focus();
  });
  return (element: HTMLElement) => {
    here.element = element;
  };
};
