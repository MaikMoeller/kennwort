/** A request whose body stops after its first byte until the test lets the rest go */
export const heldRequest = (
  app: { request: (path: string, init: RequestInit) => Response | Promise<Response> },
  path: string,
  init: { method: string; token: string; body: unknown },
) => {
  const bytes =
    init.body instanceof Uint8Array
      ? init.body
      : new TextEncoder().encode(JSON.stringify(init.body));
  const gate = Promise.withResolvers<void>();
  const reading = Promise.withResolvers<void>();
  const stream = new ReadableStream(
    {
      async pull(controller) {
        controller.enqueue(bytes.slice(0, 1));
        reading.resolve();
        await gate.promise;
        controller.enqueue(bytes.slice(1));
        controller.close();
      },
    },
    // Asked for its first byte only once the route reads: its checks from before are done by then
    { highWaterMark: 0 },
  );
  const answer = Promise.resolve(
    app.request(path, {
      method: init.method,
      headers: {
        authorization: `Bearer ${init.token}`,
        "content-type": "application/json",
        "content-length": String(bytes.length),
      },
      body: stream,
      duplex: "half",
    } as RequestInit),
  );
  /** Changes the server's state while the body is on its way, then sends the rest */
  const after = async (change: () => unknown) => {
    await reading.promise;
    await change();
    gate.resolve();
    return answer;
  };
  return { answer, after, release: gate.resolve };
};
