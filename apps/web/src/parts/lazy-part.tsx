/**
 * A part of the app that is loaded apart from the start file (#275), mostly a page opened rarely.
 * Until it is there its place says so, but only after a moment, so a fast load never flickers; once
 * loaded (preload) it renders at once like any component. If it cannot be loaded – no network, or a
 * server that has only the files of a newer version – its place says so and offers to reload, and
 * the rest of the app stays as it is. It belongs to where it is rendered: a part that arrives after
 * the lock finds its place gone and shows nothing (P-03).
 */
import { Button, m } from "@kennwort/ui";
import type { JSX } from "@solidjs/web";
import { type Component, Errored, Loading, lazy } from "solid-js";

const NOT_LOADED = "part not loaded";
const isNotLoaded = (error: unknown) => error instanceof Error && error.message === NOT_LOADED;

const PartLoading = () => (
  <p
    role="status"
    class="p-6 text-[13px] text-muted-foreground transition-opacity delay-300 duration-0 starting:opacity-0"
  >
    {m.part_loading()}
  </p>
);

const PartFailed = () => (
  <div role="alert" class="grid justify-items-start gap-3 p-6 text-[13px]">
    <p>{m.part_failed()}</p>
    <Button variant="primary" size="sm" onClick={() => location.reload()}>
      {m.update_reload()}
    </Button>
  </div>
);

/** What shows for an error under a part: only a failed load is this file's, any other goes on up */
const failed = (error: unknown): JSX.Element => {
  if (!isNotLoaded(error)) throw error;
  return <PartFailed />;
};

export type Part<P extends Record<string, unknown>> = Component<P> & {
  preload: () => Promise<unknown>;
};

export const lazyPart = <P extends Record<string, unknown>>(
  load: () => Promise<Component<P>>,
): Part<P> => {
  const Loaded = lazy(() =>
    load().then(
      (component) => ({ default: component }),
      (cause: unknown) => {
        throw new Error(NOT_LOADED, { cause });
      },
    ),
  );
  const Shown = (props: P) => (
    <Errored fallback={(error) => failed(error())}>
      <Loading fallback={<PartLoading />}>
        <Loaded {...props} />
      </Loading>
    </Errored>
  );
  return Object.assign(Shown, { preload: Loaded.preload });
};
