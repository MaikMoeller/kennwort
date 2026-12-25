import "@kennwort/ui/styles.css";
import { getLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { browserAlarms } from "../account/auto-lock.ts";
import { browserDeviceName } from "../account/device-name.ts";
import { createPopupAccount } from "../account/popup-account.ts";
import { serverApiFor } from "../account/server-api.ts";
import { browserDeviceDisk } from "../device-disk.ts";
import { browserDiskState } from "../disk-state.ts";
import { browserTabs, currentPageUrl } from "../page/current-page.ts";
import { browserSessionArea } from "../session-keys.ts";
import { Popup } from "./popup.tsx";
import { browserShortcut } from "./settings-panel.tsx";

// German or English by the browser's language only: the extension's Paraglide runtime keeps no
// chosen language (build/paraglide.ts), unlike the web app's, which remembers one.
// Light or dark follows the system for the same reason: a remembered choice would need a store
// besides the session area, and the two places on the disk take nothing but the sealed account state
// and the device's account (build/storage-rules.ts).
const start = async (root: HTMLElement) => {
  document.documentElement.lang = getLocale();
  const name = await browserDeviceName();
  const area = browserSessionArea();
  const account = createPopupAccount({
    area,
    disk: browserDiskState(),
    deviceDisk: browserDeviceDisk(),
    alarms: browserAlarms(),
    apiFor: serverApiFor((input, init) => fetch(input, init), name),
  });
  render(
    () => (
      <Popup
        account={account}
        pageUrl={() => currentPageUrl(browserTabs())}
        settings={{ area, shortcut: browserShortcut }}
      />
    ),
    root,
  );
};

const root = document.getElementById("root");
if (root) void start(root);
