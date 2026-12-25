/**
 * The devices signed in to this account (K-303, P-04): each can be signed out here. Signing out
 * this device also makes it forget the account, so the next start shows the welcome page.
 */

import type { DevicesApi } from "@kennwort/client/session/devices-api.ts";
import type { DeviceEntry } from "@kennwort/core";
import { Button, Dialog, m, panelClass, panelTitleClass } from "@kennwort/ui";
import { useQuery, useQueryClient } from "@tanstack/solid-query";
import { createEffect, createSignal, For, Loading, Show } from "solid-js";
import { queryKeys } from "../queries.ts";

const alertClass = "rounded-lg border border-danger px-3 py-2 text-[13px] text-danger";

const formatTime = (time: number) =>
  new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(time);

const DeviceRow = (props: { device: DeviceEntry; busy: boolean; onRemove: () => void }) => (
  <li class="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5">
    <div class="min-w-0 flex-1">
      <p class="font-medium">
        {props.device.name ?? m.devices_unnamed()}
        <Show when={props.device.current}>
          <span class="ml-2 text-xs font-normal text-muted-foreground">
            {m.devices_this_device()}
          </span>
        </Show>
      </p>
      <p class="text-xs text-muted-foreground">
        {m.devices_last_seen({ time: formatTime(props.device.lastSeenAt) })}
      </p>
    </div>
    <Button size="sm" class="h-11 md:h-7" disabled={props.busy} onClick={() => props.onRemove()}>
      {props.device.current ? m.devices_sign_out_this() : m.devices_sign_out()}
    </Button>
  </li>
);

/** The question before the only device with the new Secret Key forgets it */
const SignOutDialog = (props: { onCancel: () => void; onConfirm: () => void }) => (
  <Dialog
    open
    onClose={() => props.onCancel()}
    title={m.devices_kit_missing_title()}
    description={m.devices_kit_missing_text()}
    variant="destructive"
    size="sm"
    role="alertdialog"
    footer={
      <>
        <Button autofocus onClick={() => props.onCancel()}>
          {m.ui_cancel()}
        </Button>
        <Button variant="danger" onClick={() => props.onConfirm()}>
          {m.devices_kit_missing_confirm()}
        </Button>
      </>
    }
  />
);

export const DevicesSection = (props: {
  token: string;
  api: DevicesApi;
  /** A renewal's new recovery kit is not saved yet (P-12): signing out may cost the account */
  kitMissing: () => boolean;
  /** This device was signed out: the app forgets the account */
  onSignedOut: () => void;
}) => {
  const client = useQueryClient();
  // null for a list that did not load: a query holds a value, never undefined
  const devices = useQuery(() => {
    const token = props.token;
    return {
      queryKey: queryKeys.devices,
      queryFn: async () => (await props.api.devices(token)) ?? null,
    };
  });
  const [busy, setBusy] = createSignal(false);
  const [asked, setAsked] = createSignal<DeviceEntry>();
  const [failed, setFailed] = createSignal(false);
  const reload = () => client.invalidateQueries({ queryKey: queryKeys.devices });
  // The list belongs to the token it was loaded with: another sign-in loads it anew. The token
  // stays out of the query key, so the list is loaded anew by hand
  createEffect(
    () => props.token,
    () => void reload(),
    { defer: true },
  );
  const remove = async (device: DeviceEntry) => {
    setAsked(undefined);
    setBusy(true);
    setFailed(false);
    const removed = await props.api.removeDevice(props.token, device.id);
    setBusy(false);
    if (!removed) return setFailed(true);
    if (device.current) return props.onSignedOut();
    await reload();
  };
  const ask = (device: DeviceEntry) =>
    device.current && props.kitMissing() ? setAsked(device) : void remove(device);
  return (
    <section aria-labelledby="devices-title" class={panelClass}>
      <h2 id="devices-title" class={panelTitleClass}>
        {m.devices_title()}
      </h2>
      <Loading>
        <Show
          when={devices.data}
          fallback={
            <p role="alert" class={alertClass}>
              {m.devices_load_failed()}
            </p>
          }
        >
          {(list) => (
            <ul class="divide-y divide-border rounded-xl border border-border">
              <For each={list()}>
                {(device) => (
                  <DeviceRow device={device} busy={busy()} onRemove={() => ask(device)} />
                )}
              </For>
            </ul>
          )}
        </Show>
      </Loading>
      <Show when={asked()}>
        {(device) => (
          <SignOutDialog onCancel={() => setAsked(undefined)} onConfirm={() => remove(device())} />
        )}
      </Show>
      <Show when={failed()}>
        <p role="alert" class={alertClass}>
          {m.devices_remove_failed()}
        </p>
      </Show>
    </section>
  );
};
