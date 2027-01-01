/**
 * Mirrors VaultError in server/obsidian/vault.ts: an error that carries the
 * HTTP status the middleware should reply with, so route handlers can throw
 * instead of threading a response object through every helper.
 */
import { errorText } from "../../src/lib/values";
export class CalendarError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "CalendarError";
    this.status = status;
  }
}

export const EXPIRED = "The sign-in has expired or was revoked. Reconnect to keep it up to date.";

export class LoginExpiredError extends CalendarError {
  constructor(message = EXPIRED) {
    super(message, 401);
    this.name = "LoginExpiredError";
  }
}

export const isRevoked = (err: unknown) => err instanceof LoginExpiredError || /invalid_grant/.test(errorText(err));
