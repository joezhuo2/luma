import type { IncomingMessage, ServerResponse } from "node:http";
import type { Connect, Plugin } from "vite";
import { VaultError } from "../src/lib/obsidian/vaultCore";
import { errorText } from "../src/lib/values";
import type { RequireUser } from "./auth/requireUser";
import { CalendarError } from "./calendar/errors";

const MAX_BODY_BYTES = 64 * 1024;

export function sendJson(res: ServerResponse, status: number, payload: unknown) {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(body);
}

export function sendError(res: ServerResponse, err: unknown, area: string) {
  if (err instanceof CalendarError || err instanceof VaultError) {
    sendJson(res, err.status, { error: err.message });
    return;
  }
  const message = errorText(err);
  console.error(`[${area}] request failed:`, message);
  sendJson(res, 500, { error: message });
}

/** Read a JSON request body, aborting rather than buffering unbounded input. */
export function readJsonBody(req: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;

    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new CalendarError("Request body too large", 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf-8").trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new CalendarError("Body must be valid JSON"));
      }
    });

    req.on("error", reject);
  });
}

export async function checkUser(req: IncomingMessage, requireUser?: RequireUser): Promise<void> {
  if (!requireUser) throw new CalendarError("Auth is not configured on the server", 503);
  if (!(await requireUser(req))) throw new CalendarError("Unauthorized", 401);
}

export function apiPlugin(area: string, middleware: Connect.NextHandleFunction): Plugin {
  return {
    name: `luna:${area}-api`,
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
