import { flush } from "solid-js";

/**
 * Presses the vendor's button and chooses its format where the vendor has several, by the format's
 * own label, "Bitwarden (JSON)" for one; throws unless the next step is then about this format
 */
export const chooseFormat = (root: ParentNode, format: string) => {
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("li button")];
  const product = format.replace(/ \([^)]*\)$/, "");
  // Programs that read each other's exports share a button: "KeePass / KeePassXC"
  const isVendor = (name: string) =>
    [format, product].includes(name) || name.split(" / ").includes(product);
  buttons.find((button) => isVendor(button.textContent.trim()))?.click();
  flush();
  const select = root.querySelector("select");
  const option = [...(select?.options ?? [])].find((o) => o.textContent === format);
  if (select && option && !option.selected) {
    select.value = option.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    flush();
  }
  const title = root.querySelector("h2")?.textContent;
  if (title !== format) throw new Error(`no format ${format}, but ${title}`);
};
