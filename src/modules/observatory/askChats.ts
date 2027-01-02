import { createVaultNote, saveVaultNote } from "@/hooks/useVault";
import { AI_EFFORTS, AI_PROVIDER_LABELS, type AiProvider, type AiUsage } from "@/lib/ai/ai";
import { getVaultStatus, listNotesNative, parseFrontmatter, restoreVaultPath, trashVaultPath } from "@/lib/native/vaultNative";
import { parseCitations, type AskAi, type AskTurn } from "./aiAsk";
import { turnOf } from "./chatStore";
import { uid } from "./marks";
import { patchNote, slugify } from "./model";
import { splitQuote } from "./quote";
import { readOrNull } from "./resources/process";
import { readObservatorySettings } from "./settings";
import { isObject } from "@/lib/values";

const CHAT_SITES = ["x", "linkedin", "instagram"] as const;
type ChatSite = (typeof CHAT_SITES)[number];
const siteOf = (v: unknown) => CHAT_SITES.find((s) => s === v);

export interface AskChat {
  id: string;
  scope: string;
  title: string;
  turns: AskTurn[];
  side: AskTurn[];
  files: string[];
  ai: AskAi | null;
  usage: AiUsage;
  context: number;
  pinned: boolean;
  created: number;
  used: number;
  session?: string;
  site?: ChatSite;
  mode?: "look" | "make" | "chat";
  path?: string;
}
export interface ChatHead { id: string; title: string; pinned: boolean; used: number; text: string; path?: string; site?: ChatSite }

/** Chats from before v0.24.8 that name no site were about X or LinkedIn, so both list them. */
export const isOnSite = (chat: Pick<ChatHead, "site">, site: ChatSite) => (chat.site ? chat.site === site : site !== "instagram")

export const ALL_TOPICS = "_all";
export const SIGNAL_CHATS = "_signal";
export const VOYAGE_CHATS = "_voyage";
const KEY = "luna-observatory-ask-chats";
const TYPE = "observatory-chat";
const MAX_CHARS = 2_500_000;
const MAX_TITLE = 60;
const OLD_REEL_CHAT = '"site":"instagram"';
const DATA = /%%\n```json\n([^\n]+)\n```\n%%\s*$/;

export const newChat = (scope: string, ai: AskAi | null = null): AskChat => ({
  id: uid(), scope, title: "", turns: [], side: [], files: [], ai, usage: { input: 0, output: 0 }, context: 0, pinned: false, created: Date.now(), used: Date.now(),
});

export function chatTitle(turns: AskTurn[]): string {
  const first = turns.find((t) => t.role === "user");
  const text = first ? splitQuote(first.text).text.replace(/\s+/g, " ").trim() : "";
  return text.length > MAX_TITLE ? `${text.slice(0, MAX_TITLE - 1)}…` : text;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function aiOf(v: unknown): AskAi | null {
  if (!isObject(v) || v.provider === "none" || !(String(v.provider) in AI_PROVIDER_LABELS)) return null;
  const effort = AI_EFFORTS.find((e) => e === v.effort);
  return { provider: v.provider as AiProvider, model: typeof v.model === "string" ? v.model : "", ...(effort && { effort }) };
}

export function cleanChat(v: unknown): AskChat | null {
  if (!isObject(v) || typeof v.id !== "string" || typeof v.scope !== "string" || !Array.isArray(v.turns)) return null;
  const turns = v.turns.flatMap(turnOf);
  if (!turns.length) return null;
  const usage = isObject(v.usage) ? v.usage : {};
  return {
    id: v.id,
    scope: v.scope,
    title: typeof v.title === "string" && v.title ? v.title : chatTitle(turns),
    turns,
    side: Array.isArray(v.side) ? v.side.flatMap(turnOf) : [],
    files: Array.isArray(v.files) ? v.files.filter((f): f is string => typeof f === "string") : [],
    ai: aiOf(v.ai),
    usage: { input: num(usage.input), output: num(usage.output) },
    context: num(v.context),
    pinned: v.pinned === true,
    created: num(v.created),
    used: num(v.used),
    ...(typeof v.session === "string" && { session: v.session }),
    ...(siteOf(v.site) && { site: siteOf(v.site) }),
    ...((v.mode === "look" || v.mode === "make" || v.mode === "chat") && { mode: v.mode }),
  };
}

const transcript = (turns: AskTurn[]) =>
  turns
    .map((t) => {
      if (t.role === "user") return `## You\n\n${[t.text, ...(t.images ?? []).map((i) => `![[${i}]]`)].join("\n\n")}`;
      const { text, cited } = t.sources ? parseCitations(t.text, t.sources) : { text: t.text, cited: [] };
      return `## AI\n\n${text}${cited.length ? `\n\n${cited.map((s, i) => `- [${i + 1}] ${s.label}`).join("\n")}` : ""}`;
    })
    .join("\n\n");

export function serializeChat({ path: _path, ...chat }: AskChat): string {
  const data = JSON.stringify(chat).replace(/%/g, "\\u0025").replace(/`/g, "\\u0060");
  const side = chat.side.length ? `\n\n# Side questions\n\n${transcript(chat.side)}` : "";
  return patchNote(`\n# ${chat.title}\n\n${transcript(chat.turns)}${side}\n\n%%\n\`\`\`json\n${data}\n\`\`\`\n%%\n`, {
    type: TYPE, title: chat.title, pinned: chat.pinned, used: chat.used, ...(chat.site && { site: chat.site }),
  });
}

export function parseChat(raw: string): AskChat | null {
  const { data, content } = parseFrontmatter(raw.replace(/\r\n/g, "\n"));
  const m = DATA.exec(content);
  if (!m) return null;
  try {
    const chat = cleanChat(JSON.parse(m[1]!));
    return chat && { ...chat, ...(typeof data.title === "string" && data.title && { title: data.title }), pinned: data.pinned === true };
  } catch {
    return null;
  }
}

const chatDir = (folder: string, scope: string) => (scope === ALL_TOPICS || scope === SIGNAL_CHATS || scope === VOYAGE_CHATS ? `${folder}/_chats` : `${folder}/${scope}/chats`);

function readApp(): AskChat[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.flatMap((c) => cleanChat(c) ?? []) : [];
  } catch {
    return [];
  }
}

function writeApp(chats: AskChat[]) {
  let keep = [...chats].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.used - a.used);
  while (JSON.stringify(keep).length > MAX_CHARS && keep.length > 1) keep = keep.slice(0, -1);
  if (keep.length) localStorage.setItem(KEY, JSON.stringify(keep));
  else localStorage.removeItem(KEY);
}

function moved(chat: AskChat, folder: string, scope: string): AskChat {
  if (chat.scope === scope) return chat;
  const next = JSON.parse(JSON.stringify(chat).split(`"${folder}/${chat.scope}/`).join(`"${folder}/${scope}/`)) as AskChat;
  const turns = (list: AskTurn[]) => list.map((t) => (t.sources ? { ...t, sources: t.sources.map((s) => (s.code === chat.scope ? { ...s, code: scope } : s)) } : t));
  return { ...next, scope, turns: turns(next.turns), side: turns(next.side) };
}

export function renameChatScope(folder: string, from: string, to: string) {
  const chats = readApp();
  if (chats.some((c) => c.scope === from)) writeApp(chats.map((c) => (c.scope === from ? moved(c, folder, to) : c)));
}

const vaultReady = () => getVaultStatus().then((s) => s.available, () => false);

const searchText = (chat: Pick<AskChat, "turns">) => chat.turns.map((t) => t.text).join("\n").toLowerCase();

let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T,>(job: () => Promise<T>): Promise<T> => {
  const next = queue.then(job, job);
  queue = next.catch(() => {});
  return next;
};

export const listChats = (folder: string, scope: string): Promise<ChatHead[]> => inTurn(() => readHeads(folder, scope));

async function readHeads(folder: string, scope: string): Promise<ChatHead[]> {
  const heads: ChatHead[] = readApp()
    .filter((c) => c.scope === scope)
    .map((c) => ({ id: c.id, title: c.title, pinned: c.pinned, used: c.used, text: searchText(c), ...(c.site && { site: c.site }) }));
  if (await vaultReady()) {
    const dir = `${chatDir(folder, scope)}/`;
    for (const n of await listNotesNative()) {
      if (!n.path.startsWith(dir) || n.frontmatter.type !== TYPE) continue;
      const id = /-([a-z0-9]+)\.md$/.exec(n.path)?.[1];
      const site = siteOf(n.frontmatter.site) ?? (n.content.includes(OLD_REEL_CHAT) ? "instagram" : undefined);
      if (id) heads.push({ id, ...(site && { site }), title: String(n.frontmatter.title ?? n.title), pinned: n.frontmatter.pinned === true, used: num(n.frontmatter.used), text: (n.content.split("\n%%\n")[0] ?? "").toLowerCase(), path: n.path });
    }
  }
  return heads.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.used - a.used);
}

export const loadChat = (folder: string, scope: string, head: ChatHead): Promise<AskChat | null> => inTurn(() => readChat(folder, scope, head));

async function readChat(folder: string, scope: string, head: ChatHead): Promise<AskChat | null> {
  if (!head.path) return readApp().find((c) => c.id === head.id) ?? null;
  const raw = await readOrNull(head.path);
  const chat = raw && parseChat(raw.content);
  return chat ? { ...moved(chat, folder, scope), path: head.path } : null;
}

const placed = new Map<string, string>();
const deleted = new Set<string>();

export const saveChat = (folder: string, chat: AskChat): Promise<void> =>
  inTurn(async () => {
    if (deleted.has(chat.id)) return;
    const inApp = readApp();
    let path = chat.path ?? placed.get(chat.id);
    if (!path && !inApp.some((c) => c.id === chat.id) && readObservatorySettings().aiChatStore !== "app" && (await vaultReady())) {
      path = `${chatDir(folder, chat.scope)}/${new Date(chat.created).toISOString().slice(0, 10)}-${slugify(chat.title).slice(0, 40)}-${chat.id}.md`;
      placed.set(chat.id, path);
    }
    if (!path) return writeApp([{ ...chat, path: undefined }, ...inApp.filter((c) => c.id !== chat.id)]);
    const content = serializeChat(chat);
    const raw = await readOrNull(path);
    if (raw) await saveVaultNote({ path, content, expectedMtime: raw.mtime });
    else await createVaultNote({ path, content, overwrite: false });
  });

export const deleteChat = (head: ChatHead): Promise<() => Promise<void>> =>
  inTurn(async () => {
    deleted.add(head.id);
    try {
      if (head.path) {
        const { path } = head;
        const trashed = (await trashVaultPath(path)).path;
        return async () => {
          await restoreVaultPath(trashed, path);
          deleted.delete(head.id);
        };
      }
      const chats = readApp();
      const gone = chats.find((c) => c.id === head.id);
      writeApp(chats.filter((c) => c.id !== head.id));
      return async () => {
        deleted.delete(head.id);
        if (gone) writeApp([gone, ...readApp()]);
      };
    } catch (err) {
      deleted.delete(head.id);
      throw err;
    }
  });
