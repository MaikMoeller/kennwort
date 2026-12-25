import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { Dialog } from "./dialog.tsx";

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

const show = () => {
  const onClose = vi.fn();
  dispose = render(() => <Dialog open onClose={onClose} title="Sparkasse" />, document.body);
  flush();
  return { onClose, dialog: document.querySelector("dialog") as HTMLDialogElement };
};
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

it("tells its owner when the browser closed it", async () => {
  const { onClose, dialog } = show();
  dialog.close();
  await settled();
  expect(onClose).toHaveBeenCalledTimes(1);
});

// The close event comes a moment late. A dialog that must stay, since closing it would lose
// something, is open again by then; taking that event for a new close shut and opened it for ever
it("ignores the late close event of a dialog that is open again", async () => {
  const { onClose, dialog } = show();
  dialog.dispatchEvent(new Event("close"));
  await settled();
  expect(onClose).not.toHaveBeenCalled();
});
