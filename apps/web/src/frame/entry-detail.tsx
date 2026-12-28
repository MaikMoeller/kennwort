/**
 * One entry: header with title, vault, last change, star and buttons, the tags, why it is
 * „Zum Ändern“, the field card, the earlier passwords, access and history (DESIGN.md, Aufbau)
 */

import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { entryMark } from "@kennwort/client/entries/entry-icon.ts";
import { typeLabel } from "@kennwort/client/entries/entry-types.ts";
import { EXPIRES_FIELD } from "@kennwort/core";
import { Button, buttonClass, cn, getLocale, Icon, Mark, Menu, m, type Toasts } from "@kennwort/ui";
import {
  ArrowLeft,
  ArrowLeftRight,
  Ellipsis,
  History,
  KeyRound,
  Link2,
  Pencil,
  QrCode,
  Share2,
  Trash2,
} from "@kennwort/ui/icons";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { shownDay } from "../entries/expiry-text.ts";
import { sharingPassword } from "../entries/to-change.ts";
import type { FilesView } from "../files/files-wiring.tsx";
import type { Navigation } from "../navigation.ts";
import { type ListFilter, routePath } from "../routes.ts";
import {
  Card,
  FavoriteButton,
  HistoryCard,
  type Saved,
  TagList,
  ToChangeNote,
} from "./entry-detail-parts.tsx";
import { Link } from "./link.tsx";
import { openableUrl } from "./open-url.ts";
import { paneGridClass, paneGridSideClass, paneMainClass } from "./pane-layout.ts";
import { Field } from "./secret-field.tsx";
import { TotpField } from "./totp-field.tsx";

const date = (time: number) =>
  new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }).format(time);

/**
 * The ways to pass the entry on, behind „⋯“ beside the star and „Bearbeiten“ (the one primary
 * action); each greyed out where this account may not use it. „Verschieben …“ and „Löschen …“ come
 * last and only where this account may do it: who may only read does not see them at all (issue 176).
 * „Frühere Stände …“ is there for readers too: they look at earlier versions, they do not restore them (#194)
 */
const MoreActions = (props: {
  onHistory?: (() => void) | undefined;
  onShare?: (() => void) | undefined;
  onLink?: (() => void) | undefined;
  onLabel?: (() => void) | undefined;
  onDelete?: (() => void) | undefined;
  onMove?: (() => void) | undefined;
}) => (
  <Menu
    label={m.detail_more()}
    trigger={<Icon icon={Ellipsis} />}
    triggerClass={buttonClass({ variant: "outline", size: "icon" })}
    items={[
      {
        label: m.detail_share(),
        icon: Share2,
        disabled: !props.onShare,
        onSelect: () => props.onShare?.(),
      },
      {
        label: m.detail_link(),
        icon: Link2,
        disabled: !props.onLink,
        onSelect: () => props.onLink?.(),
      },
      ...(props.onLabel
        ? [{ label: m.detail_label(), icon: QrCode, onSelect: () => props.onLabel?.() }]
        : []),
      ...(props.onHistory
        ? [{ label: m.detail_history_open(), icon: History, onSelect: () => props.onHistory?.() }]
        : []),
      ...(props.onMove
        ? [{ label: m.detail_move(), icon: ArrowLeftRight, onSelect: () => props.onMove?.() }]
        : []),
      ...(props.onDelete
        ? [
            {
              label: m.detail_delete(),
              icon: Trash2,
              danger: true,
              onSelect: () => props.onDelete?.(),
            },
          ]
        : []),
    ]}
  />
);

const Detail = (props: {
  entry: ShownEntry;
  /** The other entries the entry's password stands in, linked from „Zum Ändern“ */
  others: ShownEntry[];
  nav: Navigation;
  toasts: Toasts;
  vaultName: (id: string) => string;
  onEdit?: (() => void) | undefined;
  onShare?: (() => void) | undefined;
  onLink?: (() => void) | undefined;
  onLabel?: (() => void) | undefined;
  onDelete?: (() => void) | undefined;
  onMove?: (() => void) | undefined;
  onHistory?: (() => void) | undefined;
  onFavorite?: (() => Promise<Saved> | undefined) | undefined;
  files?: FilesView | undefined;
}) => (
  <div
    class={
      props.entry.access.length > 0 || props.entry.changedAt > 0 ? paneGridSideClass : paneGridClass
    }
  >
    <div class={paneMainClass}>
      {/* On a phone the title has a line of its own: beside the mark and three buttons it had 110 px */}
      <div class="flex items-center gap-3 max-md:flex-wrap">
        <span class="grid size-12 shrink-0 place-items-center rounded-xl border border-border md:size-10">
          <Mark mark={entryMark(props.entry)} size={22} class="text-[22px] md:text-lg" />
        </span>
        <div class="grid min-w-0 flex-1 gap-0.5 max-md:order-last max-md:basis-full">
          <h1
            class="line-clamp-2 text-[22px] leading-tight font-semibold wrap-anywhere md:text-lg"
            title={props.entry.title}
          >
            {props.entry.title}
          </h1>
          <p class="truncate text-xs text-muted-foreground">
            {typeLabel(props.entry.type)} ·{" "}
            {props.entry.sharedBy === undefined
              ? m.detail_in_vault({ name: props.vaultName(props.entry.vault) })
              : m.detail_shared_by({ name: props.entry.sharedBy })}
            <Show when={props.entry.changedAt > 0}>
              {" · "}
              {m.detail_changed({ date: date(props.entry.changedAt) })}
            </Show>
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-1.5 max-md:ml-auto">
          <FavoriteButton
            favorite={props.entry.favorite}
            toasts={props.toasts}
            onToggle={props.onFavorite}
          />
          <Button
            variant="primary"
            class="w-11 px-0 sm:w-auto sm:px-3"
            aria-label={m.detail_edit()}
            disabled={!props.onEdit}
            onClick={() => props.onEdit?.()}
          >
            <Icon icon={Pencil} /> <span class="hidden sm:inline">{m.detail_edit()}</span>
          </Button>
          <MoreActions
            onShare={props.onShare}
            onLink={props.onLink}
            onLabel={props.onLabel}
            onDelete={props.onDelete}
            onMove={props.onMove}
            onHistory={props.onHistory}
          />
        </div>
      </div>
      <TagList tags={props.entry.tags} />
      <ToChangeNote entry={props.entry} others={props.others} nav={props.nav} />
      <Card title={m.detail_fields()}>
        <For each={props.entry.fields.filter((f) => f.value !== "")}>
          {(f) =>
            f.kind === "totp" ? (
              <TotpField label={f.label} value={f.value} toasts={props.toasts} />
            ) : (
              <Field
                label={f.label}
                value={f.id === EXPIRES_FIELD ? shownDay(f.value) : f.value}
                secret={f.kind === "secret"}
                mono={f.kind === "url"}
                href={f.kind === "url" ? openableUrl(f.value) : undefined}
                multiline={f.kind === "note"}
                toasts={props.toasts}
              />
            )
          }
        </For>
      </Card>
      {props.files?.(() => props.entry, props.toasts)}
      <HistoryCard entry={props.entry} toasts={props.toasts} />
    </div>
    <Show when={props.entry.access.length > 0 || props.entry.changedAt > 0}>
      <div class="grid content-start gap-5">
        <Card title={m.detail_access()}>
          <For each={props.entry.access}>{(person) => <p class="px-3.5 py-2">{person}</p>}</For>
        </Card>
        <Card title={m.detail_history()}>
          <p class="px-3.5 py-2 text-xs text-muted-foreground">
            {m.detail_changed_by({ name: props.entry.changedBy })} · {date(props.entry.changedAt)}
          </p>
        </Card>
      </div>
    </Show>
  </div>
);

export const EntryDetail = (props: {
  nav: Navigation;
  filter: ListFilter;
  selected: string | undefined;
  toasts: Toasts;
  /** The entries from the vaults (K-306), their vaults' names and how to change one */
  entries?: ShownEntry[] | undefined;
  vaultName?: ((id: string) => string) | undefined;
  onEdit?: ((entry: ShownEntry) => void) | undefined;
  /** Opens sharing for an entry of a vault this account may edit (P-10) */
  onShare?: ((entry: ShownEntry) => void) | undefined;
  /** Opens a one-time link for an entry of a vault this account may edit (K-601) */
  onLink?: ((entry: ShownEntry) => void) | undefined;
  /** A QR label for the device the entry is for (K-605); not for an entry shared with this account */
  onLabel?: ((entry: ShownEntry) => void) | undefined;
  /** Asks before an entry of a vault this account may edit goes to the trash (issue 176) */
  onDelete?: ((entry: ShownEntry) => void) | undefined;
  /** Moves an entry of a vault this account may edit to another such vault (issue 176) */
  onMove?: ((entry: ShownEntry) => void) | undefined;
  /** Lists the versions of an entry and restores one; also for an entry this account may only read (#194) */
  onHistory?: ((entry: ShownEntry) => void) | undefined;
  /** Marks an entry of a vault this account may edit as a favorite, or no longer (K-306 part 5) */
  onFavorite?: ((entry: ShownEntry) => Promise<Saved>) | undefined;
  /** The files attached to the entry, and attaching one (#195) */
  files?: FilesView | undefined;
  /** The inline editor, shown in this pane instead of the entry while it is open */
  editor?: (() => JSX.Element) | undefined;
}) => {
  const all = () => props.entries ?? [];
  const entry = () => all().find((candidate) => candidate.id === props.selected);
  const others = () => {
    const found = entry();
    return found && found.reused > 1 ? sharingPassword(found, all()) : [];
  };
  return (
    <section
      class={cn(
        "@container min-h-0 flex-1 overflow-auto",
        !props.selected && !props.editor && "hidden md:block",
      )}
    >
      <Show when={props.editor} fallback={<Shown {...props} entry={entry()} others={others()} />}>
        {(editor) => editor()()}
      </Show>
    </section>
  );
};

/** The entry chosen in the URL, with the phone's way back to the list */
const Shown = (
  props: Omit<Parameters<typeof EntryDetail>[0], "entries" | "editor"> & {
    entry: ShownEntry | undefined;
    others: ShownEntry[];
  },
) => {
  const entry = () => props.entry;
  return (
    <>
      <Show when={props.selected}>
        <Link
          nav={props.nav}
          href={routePath({ page: "entries", filter: props.filter })}
          class="flex min-h-11 items-center gap-1 px-4 pt-2 text-[15px] md:hidden"
        >
          <Icon icon={ArrowLeft} /> {m.detail_back()}
        </Link>
      </Show>
      {/* Keyed: another entry is a new view, so nothing revealed carries over (review of
          K-302). By its ID: every reload of the vaults makes new objects for the same entries */}
      <Show
        when={entry()?.id}
        keyed
        fallback={
          <div class="grid h-full place-content-center justify-items-center gap-3 p-8 text-center text-[13px] text-muted-foreground">
            <span class="grid size-12 place-items-center rounded-xl border border-dashed border-border">
              <Icon icon={KeyRound} size={20} />
            </span>
            <p>{props.selected ? m.detail_not_found() : m.detail_none()}</p>
          </div>
        }
      >
        <Show when={entry()}>
          {(found) => (
            <Detail
              entry={found()}
              others={props.others}
              nav={props.nav}
              toasts={props.toasts}
              files={props.files}
              vaultName={props.vaultName ?? (() => m.vaults_unnamed())}
              onEdit={
                props.onEdit && found().editable !== false
                  ? () => props.onEdit?.(found())
                  : undefined
              }
              onShare={
                props.onShare && found().editable !== false && found().sharedBy === undefined
                  ? () => props.onShare?.(found())
                  : undefined
              }
              onLink={
                props.onLink && found().editable !== false && found().sharedBy === undefined
                  ? () => props.onLink?.(found())
                  : undefined
              }
              onLabel={
                props.onLabel && found().sharedBy === undefined
                  ? () => props.onLabel?.(found())
                  : undefined
              }
              onDelete={
                props.onDelete && found().editable !== false && found().sharedBy === undefined
                  ? () => props.onDelete?.(found())
                  : undefined
              }
              onMove={
                props.onMove && found().editable !== false && found().sharedBy === undefined
                  ? () => props.onMove?.(found())
                  : undefined
              }
              onHistory={
                props.onHistory && found().sharedBy === undefined
                  ? () => props.onHistory?.(found())
                  : undefined
              }
              onFavorite={
                props.onFavorite && found().editable !== false && found().sharedBy === undefined
                  ? () => props.onFavorite?.(found())
                  : undefined
              }
            />
          )}
        </Show>
      </Show>
    </>
  );
};
