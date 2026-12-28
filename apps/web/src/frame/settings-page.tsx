/**
 * „Einstellungen“ (DESIGN.md, Einstellungen): groups with a title and a sentence, each a card of
 * rows with the label and its help on the left and the control on the right. From md a sticky
 * list of the groups jumps to each; on a phone the rows lead to their own screens. Locking is not
 * a setting: it sits in the rail and, on a phone, in the header of every page.
 */
import { Button, cn, getLocale, Icon, type Locale, locales, m, pageClass } from "@kennwort/ui";
import type { IconNode } from "@kennwort/ui/icons";
import {
  ArrowLeft,
  Building2,
  Download,
  Import,
  KeyRound,
  LifeBuoy,
  Plus,
  RefreshCw,
  ScrollText,
  ShieldUser,
} from "@kennwort/ui/icons";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, Show } from "solid-js";
import type { Navigation } from "../navigation.ts";
import { applyTheme, readTheme, type Theme } from "../theme.ts";
import { Link } from "./link.tsx";
import { LinkRow } from "./link-row.tsx";
import { Row } from "./settings-row.tsx";
import { SectionTabs } from "./settings-tabs.tsx";

export type SettingsProps = {
  onLocale: (locale: Locale) => void;
  onAddDevice: () => void;
  onImport?: (() => void) | undefined;
  onExport?: (() => void) | undefined;
  onEmergency?: (() => void) | undefined;
  onPassphrase?: (() => void) | undefined;
  onRenew?: (() => void) | undefined;
  onCompanies?: (() => void) | undefined;
  onAudit?: (() => void) | undefined;
  onPrivacy?: (() => void) | undefined;
  devices?: (() => JSX.Element) | undefined;
  names?: NameRows | undefined;
};

/** The rows for the company's name and the own one (#178), first in their groups */
export type NameRows = { company: () => JSX.Element; own: () => JSX.Element };

type SettingLink = { label: string; help: string; icon: IconNode; open: (() => void) | undefined };
type Group = { id: string; title: string; help: string };

/** A group: title and sentence above a card of rows */
const SettingsGroup = (props: Group & { children: JSX.Element }) => (
  <section id={props.id} aria-labelledby={`${props.id}-title`} class="grid scroll-mt-8 gap-3">
    <div class="grid gap-0.5">
      <h2 id={`${props.id}-title`} class="text-[15px] font-semibold">
        {props.title}
      </h2>
      <p class="text-[13px] text-muted-foreground">{props.help}</p>
    </div>
    {props.children}
  </section>
);

const cardClass = "divide-y divide-border rounded-xl border border-border";

/** The links of a group that this app offers, after its own row; a group without any is left out */
const LinkGroup = (props: Group & { links: SettingLink[]; children?: JSX.Element }) => (
  <Show when={props.links.filter((link) => link.open).length > 0}>
    <SettingsGroup id={props.id} title={props.title} help={props.help}>
      <div class={cardClass}>
        {props.children}
        {/* By label: the links are made anew with every answer of the server, and a row built anew
            would lose the focus and a click between press and release */}
        <For each={props.links} keyed={(link) => link.label}>
          {(link) => (
            <Show when={link().open}>
              {(open) => (
                <LinkRow {...link()} open={open()} class="first:rounded-t-xl last:rounded-b-xl" />
              )}
            </Show>
          )}
        </For>
      </div>
    </SettingsGroup>
  </Show>
);

/** Radio buttons in one row, labelled by the row's label */
const Options = <T extends string>(props: {
  labelledBy: string;
  name: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) => (
  <div role="radiogroup" aria-labelledby={props.labelledBy} class="flex flex-wrap gap-x-4 gap-y-1">
    <For each={props.options}>
      {(option) => (
        <label class="flex min-h-11 items-center gap-2 md:min-h-0">
          <input
            type="radio"
            class="accent-primary"
            name={props.name}
            value={option.value}
            checked={props.value === option.value}
            onChange={() => props.onChange(option.value)}
          />
          {option.label}
        </label>
      )}
    </For>
  </div>
);

const General = (props: { onLocale: (locale: Locale) => void }) => {
  const [theme, setTheme] = createSignal<Theme>(readTheme(globalThis.localStorage));
  const chooseTheme = (next: Theme) => {
    setTheme(next);
    applyTheme(next, document.documentElement, globalThis.localStorage);
  };
  const languages = { de: m.language_de(), en: m.language_en() } as const;
  return (
    <SettingsGroup
      id="settings-general"
      title={m.settings_group_general()}
      help={m.settings_group_general_help()}
    >
      <div class={cardClass}>
        <Row id="settings-theme" label={m.settings_theme()} help={m.settings_theme_help()}>
          <Options
            labelledBy="settings-theme"
            name="theme"
            value={theme()}
            onChange={chooseTheme}
            options={[
              { value: "system", label: m.theme_system() },
              { value: "light", label: m.theme_light() },
              { value: "dark", label: m.theme_dark() },
            ]}
          />
        </Row>
        <Row id="settings-language" label={m.settings_language()} help={m.settings_language_help()}>
          <Options
            labelledBy="settings-language"
            name="language"
            value={getLocale()}
            onChange={(locale) => props.onLocale(locale)}
            options={locales.map((locale) => ({ value: locale, label: languages[locale] }))}
          />
        </Row>
      </div>
    </SettingsGroup>
  );
};

const groups = (props: SettingsProps) => ({
  company: [
    {
      label: m.settings_companies(),
      help: m.settings_companies_help(),
      icon: Building2,
      open: props.onCompanies,
    },
    {
      label: m.audit_title(),
      help: m.settings_audit_help(),
      icon: ScrollText,
      open: props.onAudit,
    },
  ],
  data: [
    {
      label: m.settings_import(),
      help: m.settings_import_help(),
      icon: Import,
      open: props.onImport,
    },
    {
      label: m.settings_export(),
      help: m.settings_export_help(),
      icon: Download,
      open: props.onExport,
    },
  ],
  account: [
    {
      label: m.settings_passphrase(),
      help: m.settings_passphrase_help(),
      icon: KeyRound,
      open: props.onPassphrase,
    },
    {
      label: m.settings_emergency(),
      help: m.settings_emergency_help(),
      icon: LifeBuoy,
      open: props.onEmergency,
    },
    {
      label: m.settings_renew(),
      help: m.settings_renew_help(),
      icon: RefreshCw,
      open: props.onRenew,
    },
    {
      label: m.settings_privacy(),
      help: m.settings_privacy_help(),
      icon: ShieldUser,
      open: props.onPrivacy,
    },
  ],
});

export const SettingsPage = (props: SettingsProps) => {
  const links = createMemo(() => groups(props));
  const shown = createMemo((): Group[] => [
    { id: "settings-general", title: m.settings_group_general(), help: "" },
    ...(links().company.some((l) => l.open)
      ? [{ id: "settings-company", title: m.settings_group_company(), help: "" }]
      : []),
    ...(links().data.some((l) => l.open)
      ? [{ id: "settings-data", title: m.settings_group_data(), help: "" }]
      : []),
    ...(links().account.some((l) => l.open)
      ? [{ id: "settings-account", title: m.settings_group_account(), help: "" }]
      : []),
    { id: "settings-devices", title: m.settings_group_devices(), help: "" },
  ]);
  // A link may name its group in the fragment: the notice of a new device leads to the devices
  const [selected, setSelected] = createSignal(
    globalThis.location.hash.slice(1) || "settings-general",
  );
  const active = createMemo(() =>
    shown().some((g) => g.id === selected()) ? selected() : "settings-general",
  );
  const selectTab = (id: string) => {
    setSelected(id);
    if (globalThis.location.hash !== `#${id}`) {
      globalThis.history?.replaceState(globalThis.history.state, "", `#${id}`);
    }
  };
  return (
    <section aria-labelledby="page-title" class={cn(pageClass("wide"), "max-w-[66.5rem]")}>
      <h1 id="page-title" class="mb-1 text-[28px] font-semibold md:text-lg">
        {m.nav_settings()}
      </h1>
      <p class="mb-6 text-[13px] text-muted-foreground">{m.settings_intro()}</p>
      <div class="grid gap-6 md:grid-cols-[12rem_minmax(0,48rem)] md:gap-10">
        <SectionTabs groups={shown()} active={active()} onSelect={selectTab} />
        <div
          id="settings-panel"
          role="tabpanel"
          aria-labelledby={`tab-${active()}`}
          class="grid min-w-0 gap-6"
        >
          <Show when={active() === "settings-general"}>
            <General onLocale={props.onLocale} />
          </Show>
          <Show when={active() === "settings-company"}>
            <LinkGroup
              id="settings-company"
              title={m.settings_group_company()}
              help={m.settings_group_company_help()}
              links={links().company}
            >
              {props.names?.company()}
            </LinkGroup>
          </Show>
          <Show when={active() === "settings-data"}>
            <LinkGroup
              id="settings-data"
              title={m.settings_group_data()}
              help={m.settings_group_data_help()}
              links={links().data}
            />
          </Show>
          <Show when={active() === "settings-account"}>
            <LinkGroup
              id="settings-account"
              title={m.settings_group_account()}
              help={m.settings_group_account_help()}
              links={links().account}
            >
              {props.names?.own()}
            </LinkGroup>
          </Show>
          <Show when={active() === "settings-devices"}>
            <SettingsGroup
              id="settings-devices"
              title={m.settings_group_devices()}
              help={m.settings_group_devices_help()}
            >
              <div class={cardClass}>
                <Row label={m.settings_add_device()} help={m.settings_add_device_help()}>
                  <Button onClick={() => props.onAddDevice()}>
                    <Icon icon={Plus} /> {m.settings_add_device()}
                  </Button>
                </Row>
              </div>
              <div class="grid gap-4">{props.devices?.()}</div>
            </SettingsGroup>
          </Show>
        </div>
      </div>
    </section>
  );
};

/** A page under the settings: a way back to them above it, on a phone the way out of the drill */
export const SettingsChild = (props: { nav: Navigation; children: JSX.Element }) => (
  <main id="main-content" tabindex={-1} class="flex min-h-0 flex-1 flex-col">
    <Link
      nav={props.nav}
      href="/settings"
      class="flex min-h-11 w-fit items-center gap-1 px-4 pt-2 text-[15px] text-muted-foreground transition-colors hover:text-foreground md:min-h-0 md:px-8 md:pt-4 md:text-[13px]"
    >
      <Icon icon={ArrowLeft} /> {m.nav_settings()}
    </Link>
    <div class="flex min-h-0 flex-1">{props.children}</div>
  </main>
);
