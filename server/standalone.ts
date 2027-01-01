import type { IncomingMessage, ServerResponse } from "node:http";
import type { Connect } from "vite";
import { type RequireUser } from "./auth/requireUser";
import { createAiConfig, type AiEnv } from "./ai/config";
import { createAiMiddleware } from "./ai/plugin";
import { createCalendarMiddleware } from "./calendar/plugin";
import { createDataMiddleware } from "./data/plugin";
import { createMailMiddleware } from "./mail/plugin";
import { createObsidianMiddleware } from "./obsidian/plugin";
import { createPlaidMiddleware } from "./plaid/plugin";
import { createTradesMiddleware } from "./trades/plugin";
import { createWishlistMiddleware } from "./wishlist/plugin";
import { errorText } from "../src/lib/values";

/**
 * Webview origins the packaged desktop app loads from. Tauri serves the bundle
 * from `http://tauri.localhost` on Windows and `tauri://localhost` elsewhere.
 * Nothing else may call the sidecar cross-origin — a random web page open in
 * the user's browser must not be able to read the vault through it.
 */
export const DESKTOP_ORIGINS = new Set([
  "http://tauri.localhost",
  "https://tauri.localhost",
  "tauri://localhost",
]);

export interface ApiEnv extends AiEnv {
  OBSIDIAN_VAULT_PATH?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  GOOGLE_REFRESH_TOKEN?: string;
  GOOGLE_REFRESH_TOKENS_EXTRA?: string;
  MAIL_REDIRECT_URI?: string;
  MICROSOFT_CLIENT_ID?: string;
  MICROSOFT_CLIENT_SECRET?: string;
  MAIL_AI_PROVIDER?: string;
  MAIL_AI_MODEL?: string;
  MAIL_AI_API_KEY?: string;
  PLAID_CLIENT_ID?: string;
  PLAID_SECRET?: string;
  PLAID_ENV?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
}

export interface ApiHandlerOptions {
  env: ApiEnv;
  requireUser?: RequireUser;
  /** Where `.env.local` lives, so the calendar refresh token is written back there. */
  rootDir: string;
}

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

/**
 * The vault and calendar middleware from the Vite plugins, mounted on a bare
 * `node:http` handler. This is what the desktop sidecar serves: the packaged
 * app has no Vite server, so without it Archive and Google Calendar would have
 * no backend.
 */
export function createApiHandler({ env, requireUser, rootDir }: ApiHandlerOptions): Handler {
  const mailConfig = {
    googleClientId: env.GOOGLE_CLIENT_ID,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET,
    microsoftClientId: env.MICROSOFT_CLIENT_ID,
    microsoftClientSecret: env.MICROSOFT_CLIENT_SECRET,
    redirectUri: env.MAIL_REDIRECT_URI,
    aiProvider: env.MAIL_AI_PROVIDER,
    aiModel: env.MAIL_AI_MODEL,
    aiApiKey: env.MAIL_AI_API_KEY,
    rootDir,
  };
  const ai = createAiConfig(env, rootDir);
  const chain: Connect.NextHandleFunction[] = [
    createObsidianMiddleware(env.OBSIDIAN_VAULT_PATH, requireUser),
    createCalendarMiddleware(
      {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        redirectUri: env.GOOGLE_REDIRECT_URI,
        refreshToken: env.GOOGLE_REFRESH_TOKEN,
        extraRefreshTokens: env.GOOGLE_REFRESH_TOKENS_EXTRA,
        rootDir,
      },
      requireUser,
      // Consent runs in the system browser, which has no app to bounce back to.
      { returnUrl: null },
    ),
    createAiMiddleware(ai, requireUser),
    createMailMiddleware(mailConfig, requireUser, { returnUrl: null, ai }),
    createTradesMiddleware(mailConfig, requireUser),
    createPlaidMiddleware({ clientId: env.PLAID_CLIENT_ID, secret: env.PLAID_SECRET, env: env.PLAID_ENV, rootDir }, requireUser),
    createWishlistMiddleware(requireUser),
    createDataMiddleware(
      { rootDir, supabaseUrl: env.VITE_SUPABASE_URL, supabaseAnonKey: env.VITE_SUPABASE_ANON_KEY },
      requireUser,
    ),
  ];

  return (req, res) => {
    const origin = req.headers.origin;
    const allowed = Boolean(origin && DESKTOP_ORIGINS.has(origin));
    if (allowed) {
      res.setHeader("Access-Control-Allow-Origin", origin as string);
      res.setHeader("Vary", "Origin");
    }

    if (req.method === "OPTIONS") {
      if (allowed) {
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE");
        res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Luna-Rest");
        res.setHeader("Access-Control-Max-Age", "600");
        res.statusCode = 204;
      } else {
        res.statusCode = 403;
      }
      res.end();
      return;
    }

    try {
      new URL(req.url ?? "", "http://localhost");
    } catch {
      sendJson(res, 400, { error: "That address is not valid" });
      return;
    }

    const path = (req.url ?? "").split("?")[0];
    if (path === "/api/health") {
      sendJson(res, 200, { ok: true });
      return;
    }

    const fail = (err: unknown) => {
      console.error("[luna-api] request failed:", errorText(err));
      if (res.headersSent) res.destroy();
      else sendJson(res, 500, { error: "Luna could not answer that request. Try again." });
    };

    let index = 0;
    const next = () => {
      const middleware = chain[index++];
      if (!middleware) {
        sendJson(res, 404, { error: `Unknown route: ${path}` });
        return;
      }
      Promise.resolve(middleware(req as Connect.IncomingMessage, res, next) as unknown).catch(fail);
    };
    try {
      next();
    } catch (err) {
      fail(err);
    }
  };
}
