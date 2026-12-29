import type { IncomingMessage, ServerResponse } from "node:http";

export const REST_HEADER = "x-luna-rest";
export const LEAVE_MS = 60_000;
const COLLECT_MS = 10_000;
const SIGN_IN_MS = 10 * 60_000;

export function createIdle({ collect, leave }: { collect: () => void; leave: () => void }) {
  let active = 0;
  let signInUntil = 0;
  let collecting: NodeJS.Timeout | undefined;
  let leaving: NodeJS.Timeout | undefined;

  return (req: Pick<IncomingMessage, "url" | "headers">, res: Pick<ServerResponse, "on">) => {
    active++;
    clearTimeout(collecting);
    clearTimeout(leaving);
    if (req.url?.includes("/auth/start")) signInUntil = Date.now() + SIGN_IN_MS;
    const resting = req.headers[REST_HEADER] === "1";
    res.on("close", () => {
      active--;
      if (active) return;
      collecting = setTimeout(collect, COLLECT_MS).unref();
      if (!resting) return;
      leaving = setTimeout(() => {
        if (Date.now() >= signInUntil) leave();
      }, LEAVE_MS).unref();
    });
  };
}
