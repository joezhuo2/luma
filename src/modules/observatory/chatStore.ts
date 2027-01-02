import { cleanSteps } from "@/modules/chat/steps";
import { cleanImages } from "@/lib/ai/chatImages";
import type { AskSource, AskTurn } from "./aiAsk";
import type { AiImage } from "./aiImages";
import { cleanCapture, uid, type Capture } from "./marks";
import { readObservatorySettings } from "./settings";
import { isObject } from "@/lib/values";

export interface SavedChat { id: string; resource: string; image?: AiImage; capture?: Capture; turns: AskTurn[]; created: number; used: number }

const KEY = "luna-observatory-chats";
const MAX_CHARS = 2_500_000;

export const pdfChatId = (pdf: string) => `pdf:${pdf}`;
export const newChatId = () => `region:${uid()}`;

const str = (v: unknown) => typeof v === "string";

const sourceOf = (s: unknown): AskSource[] =>
  isObject(s) && str(s.key) && str(s.label) && str(s.code) ? [{ key: s.key as string, label: s.label as string, code: s.code as string, ...(typeof s.pdf === "string" && { pdf: s.pdf }), ...(typeof s.page === "number" && { page: s.page }), ...(typeof s.topic === "string" && { topic: s.topic }) }] : [];

export const turnOf = (t: unknown): AskTurn[] =>
  isObject(t) && (t.role === "user" || t.role === "assistant") && str(t.text)
    ? [{ role: t.role, text: t.text as string, ...(str(t.thinking) && { thinking: t.thinking as string }), ...(cleanSteps(t.steps).length && { steps: cleanSteps(t.steps) }), ...(t.truncated === true && { truncated: true }), ...(Array.isArray(t.sources) && { sources: t.sources.flatMap(sourceOf) }), ...(cleanImages(t.images).length && { images: cleanImages(t.images) }) }]
    : [];

const imageOf = (v: unknown): AiImage | undefined =>
  isObject(v) && str(v.name) && str(v.data) && (v.mediaType === "image/png" || v.mediaType === "image/jpeg") ? { name: v.name as string, mediaType: v.mediaType, data: v.data as string } : undefined;

function chatOf(v: unknown): SavedChat[] {
  if (!isObject(v) || !str(v.id) || !str(v.resource) || !Array.isArray(v.turns)) return [];
  const turns = v.turns.flatMap(turnOf);
  if (!turns.length) return [];
  const image = imageOf(v.image);
  const capture = cleanCapture(v.capture);
  return [{ id: v.id as string, resource: v.resource as string, turns, created: Number(v.created) || 0, used: Number(v.used) || 0, ...(image && { image }), ...(capture && { capture }) }];
}

function readChats(): SavedChat[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.flatMap(chatOf) : [];
  } catch {
    return [];
  }
}

function writeChats(chats: SavedChat[]): SavedChat[] {
  let keep = [...chats].sort((a, b) => b.used - a.used).slice(0, readObservatorySettings().aiChatCap);
  while (JSON.stringify(keep).length > MAX_CHARS) keep = keep.slice(0, -1);
  for (;;) {
    try {
      if (keep.length) localStorage.setItem(KEY, JSON.stringify(keep));
      else localStorage.removeItem(KEY);
      return keep;
    } catch {
      if (!keep.length) return keep;
      keep = keep.slice(0, -1);
    }
  }
}

export function saveChat(chat: Omit<SavedChat, "created" | "used">) {
  const all = readChats();
  const old = all.find((c) => c.id === chat.id);
  const now = Date.now();
  writeChats([{ ...chat, created: old?.created ?? now, used: now }, ...all.filter((c) => c.id !== chat.id)]);
}

export function deleteChat(id: string) {
  writeChats(readChats().filter((c) => c.id !== id));
}

export function restoreChats(resource: string): SavedChat[] {
  const now = Date.now();
  const all = readChats();
  const order = all.filter((c) => c.resource === resource).sort((a, b) => a.used - b.used);
  const kept = writeChats(all.map((c) => (c.resource === resource ? { ...c, used: now + order.indexOf(c) } : c)));
  return kept.filter((c) => c.resource === resource).sort((a, b) => a.created - b.created);
}
