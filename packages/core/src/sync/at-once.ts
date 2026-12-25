/**
 * So many entries an import sends at once (issue #339): it waits for the way to the server and back
 * far longer than the server works. A browser keeps six connections to a server without HTTP/2, one
 * of them for the live channel: four leave one for what the person does meanwhile.
 */
export const AT_ONCE = 4;

/**
 * Runs `each` for every item, at most `most` of them at a time and begun in their order; gives the
 * results in the items' order. Once one throws, no other begins, `failed` tells those under way to
 * send nothing more, and it rejects when they have ended: whoever hears of the failure knows that
 * nothing goes on behind it.
 */
export const atOnce = async <T, R>(
  items: readonly T[],
  most: number,
  each: (item: T, failed: () => boolean) => Promise<R>,
): Promise<R[]> => {
  const results: R[] = [];
  const failed: unknown[] = [];
  // One iterator for all lanes: each takes the next item no other has
  const rest = items.entries();
  const lane = async () => {
    for (const [index, item] of rest) {
      try {
        results[index] = await each(item, () => failed.length > 0);
      } catch (error) {
        failed.push(error);
      }
      if (failed.length > 0) return;
    }
  };
  await Promise.all(Array.from({ length: most }, lane));
  if (failed.length > 0) throw failed[0];
  return results;
};
