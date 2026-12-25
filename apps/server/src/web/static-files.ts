/**
 * The built web app (apps/web/dist) from the server itself, when KENNWORT_WEB_ROOT names it: one
 * origin for the app and its server, and the app's security headers on every file, set here
 * instead of in each reverse proxy (docs/sicherheitsdesign.md, P-16). Every path that is no file
 * and looks like a page gets index.html, the way the app's router expects; the service worker
 * takes over from there. Text goes out compressed (compressed.ts).
 */
import { realpathSync, statSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { appHeaders } from "@kennwort/core/headers";
import type { Context } from "hono";
import { createSender, isKnown } from "./compressed.ts";

/** Explicit types: with nosniff the browser takes them as they are */
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".sig": "text/plain; charset=utf-8",
};

/** The server's own paths answer for themselves, unknown ones too, as JSON */
const isServerPath = (path: string) =>
  ["/api", "/auth", "/health", "/operator"].some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );

/** Vite names these after their content, so they never change under their name */
const IMMUTABLE = "public, max-age=31536000, immutable";

const decoded = (path: string) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return undefined;
  }
};

/** The file itself, links resolved; undefined for anything that is not a file */
const realFile = (file: string) => {
  try {
    const real = realpathSync(file);
    return statSync(real).isFile() ? real : undefined;
  } catch {
    return undefined;
  }
};

const realRoot = (root: string) => {
  try {
    return realpathSync(root);
  } catch {
    return root;
  }
};

/** A file of the build for the path: never above the root, not through a link, never a dotfile */
const fileFor = (root: string, path: string) => {
  const hidden = path.split("/").some((segment) => segment.startsWith("."));
  const file = hidden ? undefined : realFile(resolve(root, `.${path}`));
  return file?.startsWith(`${root}${sep}`) ? file : undefined;
};

/** A page of the app: its last segment has no file extension (/entries, /s/<id>) */
const isPage = (path: string) => !(path.split("/").at(-1) ?? "").includes(".");

type Cached = { cache: string; secure: boolean };

/**
 * The file as the request asks for it. A part of a file (Range, which Bun cuts out of a file by
 * itself) is always one of the plain bytes, and only while If-Range still names them; otherwise
 * the whole file is sent from memory, which Bun leaves whole.
 */
const answer = async (
  c: Context,
  send: ReturnType<typeof createSender>,
  file: string,
  { cache, secure }: Cached,
) => {
  const part = c.req.header("range") !== undefined;
  const { etag, vary, packed } = await send(file, part ? "" : c.req.header("accept-encoding"));
  const headers = {
    ...appHeaders({ secure }),
    "cache-control": cache,
    etag,
    ...(vary ? { vary: "Accept-Encoding" } : {}),
  };
  if (isKnown(c.req.header("if-none-match"), etag))
    return new Response(null, { status: 304, headers });
  const ifRange = c.req.header("if-range");
  const moved = part && ifRange !== undefined && ifRange !== etag;
  const body = packed ?? (moved ? await Bun.file(file).bytes() : Bun.file(file));
  const length = body instanceof Uint8Array ? body.length : body.size;
  return new Response(body, {
    headers: {
      ...headers,
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      ...(packed ? { "content-encoding": "gzip" } : {}),
      // Hono drops the body of a HEAD, and its length with it
      ...(c.req.method === "HEAD" ? { "content-length": String(length) } : {}),
    },
  });
};

/** The handler for GET and HEAD of everything the server's own routes do not answer */
export const webFiles = (webRoot: string, secure: boolean) => {
  const root = realRoot(resolve(webRoot));
  const send = createSender();
  return (c: Context) => {
    const raw = new URL(c.req.url).pathname;
    const path = decoded(raw);
    if (path === undefined || isServerPath(raw) || isServerPath(path)) return c.notFound();
    const file = fileFor(root, path);
    if (file) {
      const immutable = file.startsWith(`${root}${sep}assets${sep}`);
      return answer(c, send, file, { cache: immutable ? IMMUTABLE : "no-cache", secure });
    }
    const index = isPage(path) ? fileFor(root, "/index.html") : undefined;
    return index ? answer(c, send, index, { cache: "no-cache", secure }) : c.notFound();
  };
};
