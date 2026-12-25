/** The web worker's own file (file-work.ts): one job in, one answer out */
import { movedWith, type OpenJob, type SealJob, work } from "./file-work.ts";

addEventListener("message", async (event: MessageEvent<SealJob | OpenJob>) => {
  const answer = await work(event.data);
  postMessage(answer, { transfer: movedWith(answer) });
  // The copy of the file's key made for the message went over; this one ends here
  if (answer.ok && "secret" in answer) answer.secret.key.fill(0);
});
