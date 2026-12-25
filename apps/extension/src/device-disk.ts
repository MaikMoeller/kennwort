/**
 * What the extension remembers of its account over a restart of the browser (#269): server, account
 * ID, Secret Key and device ID, so that only the passphrase is asked for again. They lie in plain
 * text in a database of the extension's own origin and not in the storage area disk-state.ts uses,
 * because that one is open to content scripts in Firefox, Chrome and Edge before 140 and Safari
 * before 27.2; a content script that opens a database gets the web page's (Chrome's documentation,
 * "Storage and cookies"). The price: whoever has the device needs only the passphrase
 * (docs/sicherheitsdesign.md, P-03).
 *
 * This is the only module that may name the browser's database, once and for this one item
 * (build/storage-rules.ts); the area it hands out takes that item in exactly this form and nothing
 * else, so no passphrase, AK, token or private key can get next to it.
 */
import { serverOrigin } from "@kennwort/client/session/server-url.ts";
import type { DiskArea } from "./disk-state.ts";
import { DEVICE_ITEM, isByteArray } from "./session-keys.ts";

export const DATABASE = "kennwort-remembered";
const STORE = "device";
/** A browser that never answers must not keep the popup empty */
const ANSWER_MS = 3_000;

const isId = (value: unknown) => isByteArray(value) && value.length === 16;

/** The bytes of an origin the extension may connect to, and nothing around it */
const isServer = (value: unknown) => {
  if (!isByteArray(value)) return false;
  const text = new TextDecoder().decode(Uint8Array.from(value));
  const origin = serverOrigin(text);
  return origin.ok && origin.value === text;
};

/** Exactly the four values of account/records.ts (deviceToKeys) */
const isDevice = (value: unknown) => {
  if (typeof value !== "object" || value === null) return false;
  if (Object.keys(value).sort().join() !== "account,device,secret,server") return false;
  const { server, account, secret, device } = value as Record<string, unknown>;
  return isServer(server) && [account, secret, device].every(isId);
};

const refuse = (): never => {
  throw new Error("only the account of this device is remembered on the disk");
};

/** An area narrowed to the one item: everything else throws, a damaged item reads as none */
export const onlyDeviceItem = (area: DiskArea): DiskArea => ({
  get: async (key) => {
    const found = key === DEVICE_ITEM ? await area.get(key) : refuse();
    return isDevice(found[DEVICE_ITEM]) ? found : {};
  },
  set: async (items) => {
    const fits = Object.keys(items).join() === DEVICE_ITEM && isDevice(items[DEVICE_ITEM]);
    return fits ? area.set(items) : refuse();
  },
  remove: async (key) => (key === DEVICE_ITEM ? area.remove(key) : refuse()),
});

/** What the browser answers, or an error where it does not */
const answered = async <T>(run: () => Promise<T>) => {
  const silence = Promise.withResolvers<never>();
  const timer = setTimeout(() => silence.reject(new Error("no answer")), ANSWER_MS); // i18n-ignore: never shown
  try {
    return await Promise.race([run(), silence.promise]);
  } finally {
    clearTimeout(timer);
  }
};

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const openDatabase = (factory: IDBFactory) => {
  const request = factory.open(DATABASE, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(STORE);
  return done(request);
};

/** One request in a transaction of its own; done only once the browser has written it */
const transact = <T>(
  factory: IDBFactory,
  mode: IDBTransactionMode,
  make: (store: IDBObjectStore) => IDBRequest<T>,
) =>
  answered(async () => {
    const db = await openDatabase(factory);
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE, mode, { durability: "strict" });
        const request = make(transaction.objectStore(STORE));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
  });

const databaseArea = (factory: IDBFactory): DiskArea => ({
  get: async (key) => {
    const value: unknown = await transact(factory, "readonly", (store) => store.get(key));
    return value === undefined ? {} : { [key]: value };
  },
  set: async (items) => {
    await transact(factory, "readwrite", (store) => store.put(items[DEVICE_ITEM], DEVICE_ITEM));
  },
  // The whole database, so that a damaged one goes as well. Every failure counts as not deleted: no
  // error says that nothing is there. SecurityError is a setting that may have been another one
  // when the account was written (Firefox, Safari), InvalidStateError a file Safari could not open,
  // UnknownError anything (IDBFactory.cpp, UniqueIDBDatabase.cpp, idb_factory.cc)
  remove: async () => {
    await answered(async () => done(factory.deleteDatabase(DATABASE)));
  },
});

/** Where this browser remembers the account, or undefined where it has no database (a test) */
export const browserDeviceDisk = (): DiskArea | undefined => {
  const factory = globalThis.indexedDB as IDBFactory | undefined;
  return factory && onlyDeviceItem(databaseArea(factory));
};
