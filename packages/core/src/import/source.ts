/**
 * An export as it lies on the disk: read piece by piece, since one with attached files may be a
 * gigabyte (#195). A read may fail when the file is gone meanwhile; that rejects and is for the
 * caller to say.
 */
export type ByteSource = {
  size: number;
  /** The bytes from `start` up to `end`, in memory of their own */
  read: (start: number, end: number) => Promise<Uint8Array>;
};

/** Bytes in memory as such a file */
export const sourceOf = (bytes: Uint8Array): ByteSource => ({
  size: bytes.length,
  read: async (start, end) => bytes.slice(start, end),
});

/** A parser of files on the disk for bytes in memory */
export const inMemory =
  <T>(parse: (source: ByteSource) => Promise<T>) =>
  (bytes: Uint8Array): Promise<T> =>
    parse(sourceOf(bytes));
