/**
 * The address of the server this app belongs to, for what leaves the device: the recovery kit, and
 * the links in invitations, one-time links and labels. The server serves the web app itself; the
 * mobile app comes from https://tauri.localhost, which opens nothing on any other device, and sets
 * the server chosen at its first start (mobile/start.tsx). Signatures name it too (P-02): it is the
 * address the device really connects to, never one from an answer.
 */
const own: { origin?: string } = {};

export const setOwnServer = (origin: string) => {
  own.origin = origin;
};
export const ownServer = () => own.origin ?? location.origin;
/**
 * Where this page itself comes from, for the pairing code only (P-04): it may be a web address only
 * on the server's own page. With ownServer() here, the app's code would send a camera app, with the
 * pairing's secret, to the page of whatever server the app is connected to
 */
export const ownPage = () => location.origin;
