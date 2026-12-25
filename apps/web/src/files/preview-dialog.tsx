/**
 * An attached file on screen (#195, P-29): an image as the pixels of a canvas, text as a text node.
 * Neither has an address, a frame or markup of the file's own, so nothing in it can run, load or
 * reach the app (preview.ts).
 */
import { Dialog, m } from "@kennwort/ui";
import { untrack } from "solid-js";
import type { Shown } from "./downloads.ts";

/** Sharp enough for any screen; the whole photo stays in the download */
const MAX_SIDE = 2048;

const draw = (canvas: HTMLCanvasElement, bitmap: ImageBitmap) => {
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
};

export const PreviewDialog = (props: { shown: Shown; onClose: () => void }) => {
  const shown = untrack(() => props.shown);
  return (
    <Dialog open onClose={() => props.onClose()} title={shown.name} size="lg">
      {shown.kind === "image" ? (
        <canvas
          ref={(canvas) => draw(canvas, shown.bitmap)}
          role="img"
          aria-label={m.file_preview_image({ name: shown.name })}
          class="mx-auto max-h-[70dvh] max-w-full rounded-lg border border-border"
        />
      ) : (
        <pre
          // Long text scrolls, also by keyboard
          tabindex={0}
          translate="no"
          class="max-h-[70dvh] overflow-auto rounded-lg border border-border bg-muted p-3 font-mono text-xs wrap-anywhere whitespace-pre-wrap"
        >
          {shown.text}
        </pre>
      )}
    </Dialog>
  );
};
