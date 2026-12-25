/**
 * The address of the server this app belongs to, for what leaves the device: the recovery kit, and
 * the links in invitations, one-time links and labels. The server serves the web app itself; the
 * mobile app comes from https://tauri.localhost, which opens nothing on any other device, and sets
 * the server chosen at its first start (mobile/start.tsx)
 */
const own: { origin?: string } = {};

export const setOwnServer = (origin: string) => {
  own.origin = origin;
};
export const ownServer = () => own.origin ?? location.origin;
