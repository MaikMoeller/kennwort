// What the screenshots of the docs and those of the extension stores share
import { expect, type Page } from "@playwright/test";
import { PASSPHRASE } from "../account.ts";

export const SERVER = "http://localhost:5176";

/** Waits until fonts and pictures are in and nothing moves any more */
export const settle = async (page: Page) => {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(400);
};

const CONNECT = {
  de: {
    account: "Konto-ID",
    secretKey: "Geräteschlüssel (Secret Key)",
    submit: "Verbinden und entsperren",
  },
  en: { account: "Account ID", secretKey: "Secret Key", submit: "Connect and unlock" },
} as const;

/** Fills in the popup's first screen, as a person does from the recovery kit */
export const connectPopup = async (
  popup: Page,
  language: keyof typeof CONNECT,
  { accountId, secretKey }: { accountId: string; secretKey: string },
) => {
  const labels = CONNECT[language];
  await popup.getByLabel("Server", { exact: true }).fill(SERVER);
  await popup.getByLabel(labels.account, { exact: true }).fill(accountId);
  await popup.getByLabel(labels.secretKey, { exact: true }).fill(secretKey);
  await popup.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await popup.getByRole("button", { name: labels.submit }).click();
};

/** The office Wi-Fi, an entry of its own kind, in the German form; the app then shows it */
export const addWifi = async (
  page: Page,
  wifi: { title: string; ssid: string; password: string },
) => {
  await page.getByRole("button", { name: "Neu", exact: true }).click();
  const form = page.getByRole("form", { name: "Neuer Eintrag" });
  await form.getByLabel("Art", { exact: true }).selectOption({ label: "WLAN" });
  await form.getByLabel("Titel").fill(wifi.title);
  await form.getByLabel("Netzwerkname").fill(wifi.ssid);
  await form.getByLabel("Passwort", { exact: true }).fill(wifi.password);
  await form.getByLabel("Sicherheit").fill("WPA3");
  await form.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("heading", { level: 1, name: wifi.title })).toBeVisible();
};
