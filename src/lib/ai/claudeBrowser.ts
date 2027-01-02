import { createListeners } from "@/lib/data/store";
import { useSyncExternalStore } from "react";
import { toolsIn, VELA } from "./chromeTools";
import { isDesktop } from "../native/platform";
import { toRecord } from "../values";

export type BrowserRule = "never" | "ask" | "always";
export type BrowserApp = "chrome" | "vela";
export type BrowserInput = Record<string, unknown>;

export interface BrowserAsk {
  id: string;
  title: string;
  detail: string;
  yes?: string;
  no?: string;
}

export interface BrowserState {
  ask: BrowserAsk | null;
  problem: string;
}

export interface BrowserAnswer {
  allow: boolean;
  message?: string;
}

export type BrowserEvent = { type: "browser"; id: string; tool: string; input: BrowserInput; site: string; always: boolean } | { type: "browser_end"; id: string };

const LOOK = new Set(["navigate", "read_page", "get_page_text", "find", "tabs_context_mcp", "tabs_create_mcp", "tabs_close_mcp", "list_connected_browsers", "select_browser"]);
const KNOWN = new Set([...LOOK, "computer", "form_input", "file_upload", "upload_image", "browser_batch", "javascript_tool", "gif_creator", "read_console_messages", "read_network_requests", "resize_window", "switch_browser"]);
const VELA_LOOK = new Set(["open", "look", "tabs", "user"].map((t) => VELA + t));
const VELA_KNOWN = new Set([...VELA_LOOK, `${VELA}act`, `${VELA}flow`]);
const VELA_LOOK_STEPS = new Set(["scroll", "hover", "wait", "open", "back", "forward", "reload"]);
const LOOK_ACTIONS = new Set(["screenshot", "scroll", "scroll_to", "wait", "zoom"]);
const REFUSED = "The user did not allow the browser. Do not ask for it again in this answer. Go on without it.";
const UNKNOWN = "Luna does not know this browser tool, so it was refused. Go on without it.";
const NO_LINK = "Claude in Chrome did not answer. In Chrome, check that the Claude extension is installed, switched on and signed in to the same account as Claude Code, then ask again.";
const NO_CHROME = "Chrome could not be opened. Install Google Chrome with the Claude extension, sign in to it with the same account as Claude Code, then ask again.";

const velaSteps = (input: BrowserInput) => (Array.isArray(input.steps) ? input.steps.map((s) => String(toRecord(s).do)) : [""]);

export function browserActs(tool: string, input: BrowserInput): boolean {
  if (tool === `${VELA}act`) return !velaSteps(input).every((s) => VELA_LOOK_STEPS.has(s));
  if (tool === `${VELA}open`) return "rules" in input || "proxy" in input;
  if (tool.startsWith(VELA)) return !VELA_LOOK.has(tool);
  if (tool === "computer") return !LOOK_ACTIONS.has(String(input.action));
  if (tool === "navigate") return /^\s*(?!https?:)[a-z][a-z\d+.-]*:/i.test(String(input.url ?? ""));
  return !LOOK.has(tool);
}

function velaTitle(tool: string, input: BrowserInput): string {
  if (!browserActs(tool, input)) return "Claude wants to read pages in Vela";
  const doing = new Set(velaSteps(input).filter((s) => !VELA_LOOK_STEPS.has(s)).map((s) => (/click/.test(s) ? "click" : /^(fill|type|press)$/.test(s) ? "type" : s === "upload" ? "upload a file" : "act")));
  return `Claude wants to ${tool !== `${VELA}act` ? "act" : doing.size > 1 ? "do several things" : [...doing][0]} in Vela`;
}

function titleOf(tool: string, input: BrowserInput): string {
  if (tool.startsWith(VELA)) return velaTitle(tool, input);
  if (!browserActs(tool, input)) return "Claude wants to read pages in your Chrome";
  const action = String(input.action ?? "");
  if (tool === "form_input" || action === "type" || action === "key") return "Claude wants to type in your Chrome";
  if (tool === "file_upload" || tool === "upload_image") return "Claude wants to upload a file in your Chrome";
  if (tool === "computer" && /click/.test(action)) return "Claude wants to click in your Chrome";
  if (tool === "browser_batch") return "Claude wants to do several things in your Chrome";
  return "Claude wants to act in your Chrome";
}

const visible = (text: string) =>
  text
    .replace(/[\p{C}\p{Zl}\p{Zp}\p{DI}\u2800]|(?! )\p{Zs}/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`)
    .replace(/ {4,}/g, (gap) => `[${gap.length} spaces]`);

const detailOf = (input: BrowserInput, site: string) =>
  [
    ...(site ? [`site now: ${visible(site)}`] : []),
    ...Object.entries(input)
      .filter(([key]) => key !== "tabId" && key !== "createIfEmpty")
      .map(([key, value]) => visible(`${key}: ${JSON.stringify(value)}`))
      .sort((a, b) => a.length - b.length),
  ].join("\n");

async function openChrome(live: () => boolean): Promise<string> {
  if (!isDesktop() || !/Windows/i.test(navigator.userAgent)) return "";
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    if (!live()) return "";
    return (await invoke<boolean>("open_chrome")) ? "" : NO_LINK;
  } catch {
    return NO_CHROME;
  }
}

const IDLE: BrowserState = { ask: null, problem: "" };
const looked = new Set<string>();
const queues = new Map<string, Promise<unknown>>();
const states = new Map<string, BrowserState>();
const pending = new Map<string, { chat: string; settle: (allow: boolean) => void }>();
const { emit, subscribe } = createListeners();

function show(chat: string, patch: Partial<BrowserState>) {
  const next = { ...(states.get(chat) ?? IDLE), ...patch };
  if (next.ask || next.problem) states.set(chat, next);
  else states.delete(chat);
  emit();
}

export function decideBrowser(chat: string, tool: string, input: BrowserInput, always: boolean, ask: (title: string, detail: string) => Promise<boolean>, live: () => boolean, site = ""): Promise<BrowserAnswer> {
  const acts = browserActs(tool, input);
  const decide = async (): Promise<BrowserAnswer> => {
    if (!live()) return { allow: false, message: REFUSED };
    if (toolsIn(tool, input).some((t) => !KNOWN.has(t) && !VELA_KNOWN.has(t))) return { allow: false, message: UNKNOWN };
    if (!always && (acts || !looked.has(chat))) {
      if (!(await ask(titleOf(tool, input), detailOf(input, site || (acts ? "not known" : ""))))) return { allow: false, message: REFUSED };
      if (!acts) looked.add(chat);
    }
    const problem = states.get(chat)?.problem || (tool.startsWith(VELA) ? "" : await openChrome(live));
    if (!live()) return { allow: false, message: REFUSED };
    if (!problem) return { allow: true };
    show(chat, { problem });
    return { allow: false, message: `${problem} Tell the user exactly this, and go on without the browser.` };
  };
  const next = (queues.get(chat) ?? Promise.resolve()).then(decide);
  queues.set(chat, next.catch(() => undefined));
  return next;
}

export const browserDesk = {
  subscribe,
  get: (chat: string) => states.get(chat) ?? IDLE,
  answer(id: string, allow: boolean) {
    const waiting = pending.get(id);
    if (!waiting) return;
    pending.delete(id);
    show(waiting.chat, { ask: null });
    waiting.settle(allow);
  },
  clear: (chat: string) => show(chat, IDLE),
  offer: (chat: string, title: string, detail: string, signal: AbortSignal) =>
    new Promise<boolean>((settle) => {
      if (signal.aborted) return settle(false);
      const id = crypto.randomUUID();
      pending.set(id, { chat, settle });
      signal.addEventListener("abort", () => browserDesk.answer(id, false), { once: true });
      show(chat, { ask: { id, title, detail, yes: "Allow this time", no: "Not now" } });
    }),
  run(chat: string, once = false) {
    if (once) looked.add(chat);
    const live = new Set<string>();
    let over = false;
    show(chat, IDLE);
    return {
      event(e: BrowserEvent, reply: (id: string, answer: BrowserAnswer) => Promise<unknown>) {
        if (e.type === "browser_end") {
          live.delete(e.id);
          browserDesk.answer(e.id, false);
          return;
        }
        const { id } = e;
        live.add(id);
        const ask = (title: string, detail: string) =>
          new Promise<boolean>((settle) => {
            if (over || !live.has(id)) return settle(false);
            pending.set(id, { chat, settle });
            show(chat, { ask: { id, title, detail } });
          });
        void decideBrowser(chat, e.tool, e.input, e.always, ask, () => live.has(id) && !over, e.site)
          .then((answer) => (live.has(id) && !over ? reply(id, answer) : undefined))
          .catch(() => undefined);
      },
      end() {
        over = true;
        if (once) looked.delete(chat);
        [...pending].filter(([, p]) => p.chat === chat).forEach(([id]) => browserDesk.answer(id, false));
        show(chat, IDLE);
      },
    };
  },
  _reset() {
    looked.clear();
    queues.clear();
    states.clear();
    pending.clear();
  },
};

export const useBrowserState = (chat: string) => useSyncExternalStore(browserDesk.subscribe, () => browserDesk.get(chat));
