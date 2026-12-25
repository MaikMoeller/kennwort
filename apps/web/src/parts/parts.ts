/**
 * The pages with a file of their own (#275), so the app starts without them: those opened rarely,
 * and the large ones. A page of a few kilobytes stays in the start file: a request of its own
 * would cost more than it saves. The signed release lists every file (P-16), so the service worker
 * has them all for offline use.
 */
import { lazyPart } from "./lazy-part.tsx";

export const ImportPage = lazyPart(() =>
  import("../import/import-page.tsx").then((file) => file.ImportPage),
);
export const ExportPage = lazyPart(() =>
  import("../export/export-page.tsx").then((file) => file.ExportPage),
);
export const AuditSection = lazyPart(() =>
  import("../audit/audit-wiring.tsx").then((file) => file.AuditSection),
);
export const EmergencyPage = lazyPart(() =>
  import("../emergency/emergency-page.tsx").then((file) => file.EmergencyPage),
);
export const PrivacyPage = lazyPart(() =>
  import("../privacy/privacy-page.tsx").then((file) => file.PrivacyPage),
);
export const SecurityPage = lazyPart(() =>
  import("../security/security-page.tsx").then((file) => file.SecurityPage),
);
export const MembersPage = lazyPart(() =>
  import("../members/members-page.tsx").then((file) => file.MembersPage),
);
export const VaultsPage = lazyPart(() =>
  import("../vaults/vaults-page.tsx").then((file) => file.VaultsPage),
);

export const RenewPage = lazyPart(() =>
  import("../account/renew-page.tsx").then((file) => file.RenewPage),
);

/**
 * The ways into an account besides unlocking: each once per person or device. The invitation and
 * the sign-in with the company stay in the start file: the secret their address brings is dropped
 * from it at once, so a page that failed to load would lose it with the reload it offers. They show
 * the recovery kit, so that is always there too: once keys are made, nothing is left to load.
 */
export const SetupPage = lazyPart(() =>
  import("../account/setup-page.tsx").then((file) => file.SetupPage),
);
export const RecoverPage = lazyPart(() =>
  import("../account/recover-page.tsx").then((file) => file.RecoverPage),
);
export const RecoverCompanyPage = lazyPart(() =>
  import("../account/recover-company-page.tsx").then((file) => file.RecoverCompanyPage),
);
export const PairPage = lazyPart(() =>
  import("../account/pair-page.tsx").then((file) => file.PairPage),
);

export const AddDevicePage = lazyPart(() =>
  import("../account/add-device-page.tsx").then((file) => file.AddDevicePage),
);
export const PassphrasePage = lazyPart(() =>
  import("../account/passphrase-page.tsx").then((file) => file.PassphrasePage),
);
export const CompaniesPage = lazyPart(() =>
  import("../companies/companies-page.tsx").then((file) => file.CompaniesPage),
);
export const LinksPage = lazyPart(() =>
  import("../links/links-page.tsx").then((file) => file.LinksPage),
);
export const NotificationsPage = lazyPart(() =>
  import("../notifications/notifications-page.tsx").then((file) => file.NotificationsPage),
);

/** The files of an entry (#195), with all that seals, uploads, opens and shows one */
export const FilesCard = lazyPart(() =>
  import("../files/files-card.tsx").then((file) => file.FilesCard),
);

/** The dialog that moves entries to another vault (issue 176) */
export const MoveDialog = lazyPart(() =>
  import("../entries/entry-move.tsx").then((file) => file.MoveDialog),
);

/** What takes an entry's files along to another vault */
export const loadCarry = () =>
  Promise.all([
    import("../files/carry.ts"),
    import("../files/in-worker.ts"),
    // Imported by the client where it moves entries (entry-move.ts)
    import("@kennwort/client/entries/move-files.ts"),
  ]);

const parts = [
  FilesCard,
  MoveDialog,
  ImportPage,
  ExportPage,
  AuditSection,
  EmergencyPage,
  PrivacyPage,
  SecurityPage,
  MembersPage,
  VaultsPage,
  RenewPage,
  SetupPage,
  RecoverPage,
  RecoverCompanyPage,
  PairPage,
  AddDevicePage,
  PassphrasePage,
  CompaniesPage,
  LinksPage,
  NotificationsPage,
];

/**
 * Loads everything the app loads later. An open tab then holds all of its own version, however
 * many updates the server and the service worker go through meanwhile, and a page opens without a
 * wait. What fails here is tried again when it is needed.
 */
export const preloadParts = () =>
  Promise.allSettled([
    ...parts.map((part) => part.preload()),
    // The generator's word list and the QR reader (packages/ui generator/make.ts, qr/qr.ts)
    import("@kennwort/core/words"),
    import("jsqr"),
    loadCarry(),
  ]);

/** Once the first page is on screen and the browser has nothing else to do; Safari has no idle call */
export const preloadWhenIdle = () => {
  const run = () => void preloadParts();
  if ("requestIdleCallback" in globalThis) requestIdleCallback(run, { timeout: 5000 });
  else setTimeout(run, 1000);
};
