/**
 * Runs one job for an attached file in a web worker of its own (file-work.ts) and ends it: after the
 * answer, when the person cancels, and when the app locks. An ended worker's memory is gone at once,
 * and with it what of the file and its key it held.
 */
import {
  type Answer,
  type Failed,
  moved,
  type Opened,
  type OpenJob,
  type Sealed,
  type SealJob,
} from "./file-work.ts";

export type FileWork = {
  (job: SealJob, signal: AbortSignal): Promise<Sealed | Failed>;
  (job: OpenJob, signal: AbortSignal): Promise<Opened | Failed>;
};
type Spawned = Pick<
  Worker,
  "postMessage" | "terminate" | "onmessage" | "onerror" | "onmessageerror"
>;

const spawnWorker = (): Spawned =>
  new Worker(new URL("./file-worker.ts", import.meta.url), { type: "module" });

export const inWorker = (spawn: () => Spawned = spawnWorker): FileWork => {
  const run = (job: SealJob | OpenJob, signal: AbortSignal) =>
    new Promise<Answer>((resolve, reject) => {
      signal.throwIfAborted();
      const worker = spawn();
      const end = () => {
        worker.terminate();
        signal.removeEventListener("abort", stop);
      };
      const stop = () => {
        end();
        reject(signal.reason);
      };
      const answer = (given: Answer) => {
        end();
        resolve(given);
      };
      signal.addEventListener("abort", stop);
      worker.onmessage = (event: MessageEvent<Answer>) => answer(event.data);
      worker.onerror = () => answer({ ok: false, error: "no-worker" });
      worker.onmessageerror = () => answer({ ok: false, error: "no-worker" });
      worker.postMessage(job, job.kind === "open" ? moved(job.chunks) : []);
    });
  return run as FileWork;
};
