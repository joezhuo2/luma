import type { Connect, Plugin } from "vite";
import type { RequireUser } from "../auth/requireUser";
import { CalendarError as WishlistError } from "../calendar/errors";
import { readJsonBody, sendJson } from "../calendar/plugin";
import { fetchPage, type FetchOptions } from "./fetchPage";
import { isRobotPage, readProduct } from "./readers";
import { errorText } from "../../src/lib/values";

const ROUTE = "/api/wishlist/read";
const MAX_LINK = 4000;

export function createWishlistMiddleware(requireUser?: RequireUser, options?: FetchOptions): Connect.NextHandleFunction {
  return async (req, res, next) => {
    if ((req.url ?? "").split("?")[0] !== ROUTE) return next();
    try {
      if (!requireUser) throw new WishlistError("Auth is not configured on the server", 503);
      if (!(await requireUser(req))) throw new WishlistError("Unauthorized", 401);
      if (req.method !== "POST") throw new WishlistError("Use POST", 405);
      const body = (await readJsonBody(req)) as { url?: unknown } | null;
      const link = body?.url;
      if (typeof link !== "string" || !link.trim() || link.length > MAX_LINK) throw new WishlistError("Paste a link to a product");
      const page = await fetchPage(link.trim(), options);
      if (isRobotPage(page.html)) throw new WishlistError("The store asked if Luna is a robot, so the page could not be read", 422);
      sendJson(res, 200, readProduct(page.html, page.url));
    } catch (err) {
      const status = (err as { status?: unknown }).status;
      if (typeof status === "number") return sendJson(res, status, { error: (err as Error).message });
      console.error("[wishlist] request failed:", errorText(err));
      sendJson(res, 500, { error: "Luna could not read that page" });
    }
  };
}

export function wishlistApi(requireUser?: RequireUser): Plugin {
  const middleware = createWishlistMiddleware(requireUser);
  return {
    name: "luna:wishlist-api",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
