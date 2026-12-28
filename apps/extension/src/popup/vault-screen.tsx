/**
 * The popup while the account is open (DESIGN.md, Extension-Popup): search, the entries for the
 * page in the active tab, all entries or the favorites, the generator, and a footer with the lock
 * time and a link to the web app. The generator or the settings (opened from the popup's head,
 * shell.tsx) take the place of the list. Vaults and entries load as account/load-entries.ts
 * describes. A match for the page shows its one-time code (#183).
 */
import {
  Button,
  createSecondClock,
  createStartFocus,
  Icon,
  m,
  NothingFound,
  SearchInput,
  type Toasts,
  toggleVariants,
} from "@kennwort/ui";
import { GeneratorPanel } from "@kennwort/ui/generator/generator-panel.tsx";
import { WandSparkles } from "@kennwort/ui/icons";
import { createMemo, createSignal, Match, onSettled, Show, Switch } from "solid-js";
import { createEntryLoad } from "../account/load-entries.ts";
import type { PopupAccount } from "../account/popup-account.ts";
import { refreshAlertList } from "../alert/alert-refresh.ts";
import { EntrySection, NoEntries } from "./entry-list.tsx";
import { type SettingsDeps, SettingsPanel } from "./settings-panel.tsx";
import { forPage, listed } from "./view.ts";

const Chip = (props: { pressed: boolean; onClick: () => void; children: string }) => (
  <button
    type="button"
    aria-pressed={props.pressed ? "true" : "false"}
    class={toggleVariants()}
    onClick={() => props.onClick()}
  >
    {props.children}
  </button>
);

export const VaultScreen = (props: {
  account: PopupAccount;
  /** The host of the page in the active tab, if there is one the extension may read */
  host: () => string | undefined;
  toasts: Toasts;
  /** Where the settings lie and what the browser's shortcut for the popup is */
  settings: SettingsDeps;
  /** Whether the settings show in place of the list; the popup's head opens and closes them */
  settingsOpen: boolean;
  onSettingsClose: () => void;
  /** The time of day in milliseconds, by which the one-time codes go; tests pass a fixed one */
  now?: () => number;
}) => {
  const { load, entries, start } = createEntryLoad(props.account, {
    policy: true,
    onEntries: refreshAlertList,
  });
  const [search, setSearch] = createSignal("");
  const [favoritesOnly, setFavoritesOnly] = createSignal(false);
  const [generator, setGenerator] = createSignal(false);
  /** What takes the place of the list: the settings, else the generator */
  const panel = () => (props.settingsOpen ? "settings" : generator() ? "generator" : undefined);
  const toggleGenerator = () => {
    setGenerator(panel() !== "generator");
    props.onSettingsClose();
  };
  const now = () => (props.now ?? Date.now)();
  const time = createSecondClock(now);
  const matches = createMemo(() => forPage(entries(), props.host()));
  const rest = createMemo(() => listed(entries(), search(), favoritesOnly()));

  // Once: closing the generator leaves the focus on its button
  const searchFirst = createStartFocus();
  // Once, when the screen is there
  onSettled(() => void start());

  const listTitle = () =>
    search().trim() !== ""
      ? m.popup_search_results()
      : favoritesOnly()
        ? m.nav_favorites()
        : m.nav_all();

  return (
    <>
      <main aria-label={m.app_name()} class="flex min-h-0 flex-1 flex-col">
        <Show
          when={panel() === undefined}
          fallback={
            <Show
              when={panel() === "generator"}
              fallback={
                <SettingsPanel area={props.settings.area} shortcut={props.settings.shortcut} />
              }
            >
              <section aria-labelledby="generator-title" class="grid gap-3 overflow-y-auto p-4">
                <h1 id="generator-title" class="text-[15px] font-semibold">
                  {m.nav_generator()}
                </h1>
                <GeneratorPanel toasts={props.toasts} />
              </section>
            </Show>
          }
        >
          <div ref={searchFirst} class="grid gap-2 border-b border-border p-3">
            <h1 class="sr-only">{m.nav_entries()}</h1>
            <SearchInput
              label={m.list_search()}
              placeholder={m.list_search_placeholder()}
              value={search()}
              onInput={(event) => setSearch(event.currentTarget.value)}
            />
            <fieldset class="flex gap-1.5">
              <legend class="sr-only">{m.list_filters()}</legend>
              <Chip pressed={!favoritesOnly()} onClick={() => setFavoritesOnly(false)}>
                {m.chip_all()}
              </Chip>
              <Chip pressed={favoritesOnly()} onClick={() => setFavoritesOnly(true)}>
                {m.nav_favorites()}
              </Chip>
            </fieldset>
          </div>
          <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
            <Switch>
              <Match when={load() === "loading"}>
                <p role="status" class="p-2 text-xs text-muted-foreground">
                  {m.popup_loading()}
                </p>
              </Match>
              <Match when={load() === "failed" || load() === "untrusted"}>
                <p
                  role="alert"
                  class="m-2 rounded-lg border border-danger px-3 py-2 text-xs text-danger"
                >
                  {load() === "untrusted" ? m.popup_untrusted() : m.popup_load_failed()}
                </p>
              </Match>
              <Match when={load() === "ready"}>
                <Show when={search().trim() === "" && !favoritesOnly()}>
                  <Show
                    when={props.host()}
                    fallback={
                      <p class="mx-2 mt-2 mb-3 rounded-lg bg-accent px-3 py-2 text-xs text-foreground">
                        {m.popup_no_page()}
                      </p>
                    }
                  >
                    {(host) => (
                      <EntrySection
                        title={m.popup_for_host({ host: host() })}
                        entries={matches()}
                        empty={<NoEntries text={m.popup_no_matches()} />}
                        toasts={props.toasts}
                        codes={{ time, now, show: true }}
                      />
                    )}
                  </Show>
                </Show>
                <EntrySection
                  title={listTitle()}
                  entries={rest()}
                  empty={
                    <Show when={search().trim()} fallback={<NoEntries text={m.list_empty()} />}>
                      {(text) => (
                        <NothingFound
                          search={text()}
                          inAll={favoritesOnly() ? listed(entries(), text(), false).length : 0}
                          onAll={() => setFavoritesOnly(false)}
                        />
                      )}
                    </Show>
                  }
                  toasts={props.toasts}
                  codes={{ time, now, show: false }}
                />
              </Match>
            </Switch>
          </div>
        </Show>
      </main>
      <footer class="flex items-center gap-2 border-t border-border bg-muted/60 px-3 py-2 text-xs">
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={panel() === "generator" ? "true" : "false"}
          onClick={toggleGenerator}
        >
          <Icon icon={WandSparkles} />
          {m.nav_generator()}
        </Button>
        <span class="min-w-0 flex-1 truncate text-muted-foreground">
          {m.popup_lock_after({ minutes: props.account.lockMinutes() })}
        </span>
        <a
          href={props.account.device()?.server}
          target="_blank"
          rel="noopener noreferrer"
          class="font-medium underline-offset-4 hover:underline"
        >
          {m.popup_open_web_app()}
        </a>
      </footer>
    </>
  );
};
