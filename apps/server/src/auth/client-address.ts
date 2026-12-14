/**
 * The address a rate limit counts (review of K-203): the socket's peer, which a client cannot
 * choose. Behind a reverse proxy (Caddy in Compose/Quadlet) every request comes from a loopback or
 * private network, so there the address the proxy appended last to X-Forwarded-For counts
 * (maxProxies: 1); anything before it or from an untrusted peer is ignored, and IPv4/IPv6 are
 * canonicalized so varying notation never gets a fresh bucket.
 */
import { createClientIp } from "@speicherstadt/auth-security/client-ip";
import { rateLimitKey } from "@speicherstadt/auth-security/ip";

const PRIVATE_PROXIES = [
  "127.0.0.0/8",
  "::1",
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "fc00::/7",
] as const;

export type ClientEnv = { address?: string } | undefined;
export type ClientAddress = (request: Request, env: ClientEnv) => string;

export const clientAddress = (behindProxy: boolean): ClientAddress => {
  const resolve = createClientIp(
    behindProxy ? { trustedProxies: PRIVATE_PROXIES, maxProxies: 1 } : { trustedProxies: [] },
  );
  return (request, env) => resolve(request.headers, env?.address) ?? "unknown";
};

/**
 * What a limit counts an address as (#180): IPv4 as it is, IPv6 by its /64, since every IPv6
 * subscriber has at least that many addresses and could pick a fresh one per request (RFC 6177,
 * section 2: end sites get "/64, and in most cases significantly more")
 */
export const addressKey = (address: string) => rateLimitKey(address) ?? address;
