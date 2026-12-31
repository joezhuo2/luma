import { createHash, randomBytes } from "node:crypto";
import { CalendarError as MailError, LoginExpiredError } from "../calendar/errors";
import { cleanText, htmlToText } from "./google";
import type { FetchedMessage, MailConfig, StoredAccount } from "./types";

const AUTHORITY = "https://login.microsoftonline.com/common/oauth2/v2.0";
const GRAPH = "https://graph.microsoft.com/v1.0";
const SCOPES = "offline_access Mail.Read User.Read";
const MAX_MESSAGES = 200;
const TIMEOUT_MS = 30_000;
const UNREACHABLE = "Microsoft did not answer. Check your connection, then try again.";

const NEEDS_ADMIN = /\bAADSTS(?:65001|90094|90095|50105|53003)\b/;
const SIGN_IN_AGAIN = new Set(["invalid_grant", "interaction_required", "consent_required", "login_required"]);
export const ADMIN_MESSAGE =
  "Your school or work does not let you connect Luna by yourself. Its administrator has to approve the app first: ask the IT help desk to grant it Mail.Read and User.Read, then connect again.";

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
}

interface GraphMessage {
  id: string;
  subject?: string | null;
  from?: { emailAddress?: { name?: string; address?: string } } | null;
  receivedDateTime: string;
  bodyPreview?: string | null;
  body?: { contentType?: string; content?: string | null } | null;
  webLink?: string | null;
}

export const microsoftRedirect = (config: MailConfig) => (config.redirectUri ?? "").replace("//127.0.0.1", "//localhost");

export function microsoftProblem(error: string, description = ""): string {
  if (NEEDS_ADMIN.test(description)) return `${ADMIN_MESSAGE} (${NEEDS_ADMIN.exec(description)?.[0]})`;
  if (error === "access_denied" || /\bAADSTS65004\b/.test(description)) {
    return "Microsoft did not get your permission. Connect again and accept, or ask your school's or work's administrator to approve Luna if Microsoft said approval is needed.";
  }
  return `Microsoft sign-in failed: ${description.split(/\r?\n/)[0] || error}`;
}

export function createPkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export function microsoftAuthUrl(config: MailConfig, state: string, challenge: string): string {
  const params = new URLSearchParams({
    client_id: config.microsoftClientId ?? "",
    response_type: "code",
    redirect_uri: microsoftRedirect(config),
    response_mode: "query",
    scope: SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return `${AUTHORITY}/authorize?${params}`;
}

async function request(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new MailError(UNREACHABLE, 502);
  }
}

const readReply = (res: Response): Promise<unknown> =>
  res.json().catch(() => {
    if (res.ok) throw new MailError(UNREACHABLE, 502);
    return {};
  });

async function requestToken(config: MailConfig, grant: Record<string, string>): Promise<TokenResponse> {
  const body = new URLSearchParams({
    client_id: config.microsoftClientId ?? "",
    scope: SCOPES,
    redirect_uri: microsoftRedirect(config),
    ...grant,
  });
  if (config.microsoftClientSecret) body.set("client_secret", config.microsoftClientSecret);
  const res = await request(`${AUTHORITY}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = (await readReply(res)) as Partial<TokenResponse> & {
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    const message = microsoftProblem(data.error || `HTTP ${res.status}`, data.error_description);
    if (grant.grant_type === "refresh_token" && SIGN_IN_AGAIN.has(data.error ?? "")) {
      throw new LoginExpiredError(NEEDS_ADMIN.test(data.error_description ?? "") ? message : undefined);
    }
    throw new MailError(message, 502);
  }
  return data as TokenResponse;
}

function messageText({ body }: GraphMessage): string | undefined {
  const content = body?.content ?? "";
  return cleanText(body?.contentType?.toLowerCase() === "html" ? htmlToText(content) : content) || undefined;
}

async function graphGet<T>(url: string, accessToken: string): Promise<T> {
  const res = await request(url, { headers: { authorization: `Bearer ${accessToken}`, prefer: 'outlook.body-content-type="text"' } });
  const data = (await readReply(res)) as T & { error?: { message?: string } };
  if (!res.ok) {
    throw new MailError(`Microsoft Graph: ${data.error?.message || `HTTP ${res.status}`}`, 502);
  }
  return data;
}

export async function microsoftExchange(
  config: MailConfig,
  code: string,
  verifier: string,
): Promise<{ email: string; refreshToken: string }> {
  const tokens = await requestToken(config, {
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
  });
  if (!tokens.refresh_token) throw new MailError("Microsoft did not return a refresh token", 502);
  const me = await graphGet<{ mail?: string | null; userPrincipalName: string }>(`${GRAPH}/me`, tokens.access_token);
  return { email: me.mail ?? me.userPrincipalName, refreshToken: tokens.refresh_token };
}

export async function listOutlook(
  config: MailConfig,
  account: StoredAccount,
  since: number,
  saveToken: (refreshToken: string) => Promise<void>,
): Promise<FetchedMessage[]> {
  const tokens = await requestToken(config, {
    grant_type: "refresh_token",
    refresh_token: account.refreshToken,
  });
  if (tokens.refresh_token && tokens.refresh_token !== account.refreshToken) {
    await saveToken(tokens.refresh_token);
  }

  let url: string | undefined =
    `${GRAPH}/me/messages?$select=id,subject,from,receivedDateTime,bodyPreview,body,webLink` +
    `&$filter=${encodeURIComponent(`receivedDateTime ge ${new Date(since).toISOString()}`)}` +
    `&$orderby=${encodeURIComponent("receivedDateTime desc")}&$top=50`;
  const messages: GraphMessage[] = [];
  while (url && messages.length < MAX_MESSAGES) {
    const page: { value?: GraphMessage[]; "@odata.nextLink"?: string } = await graphGet(url, tokens.access_token);
    messages.push(...(page.value ?? []));
    const nextLink = page["@odata.nextLink"];
    url = nextLink?.startsWith(`${GRAPH}/`) ? nextLink : undefined;
  }

  return messages.slice(0, MAX_MESSAGES).map((m) => ({
    messageId: m.id,
    from: m.from?.emailAddress?.name || m.from?.emailAddress?.address || "",
    fromAddress: m.from?.emailAddress?.address ?? "",
    subject: m.subject ?? "",
    snippet: m.bodyPreview ?? "",
    text: messageText(m),
    receivedAt: new Date(m.receivedDateTime).toISOString(),
    url: m.webLink ?? "",
  }));
}
