import { toRecord } from "../values";

export const CHROME_TOOLS = "mcp__claude-in-chrome__";
export const VELA_TOOLS = "mcp__vela__";
export const VELA = "vela:";

export const browserTool = (name: string): string | null => (name.startsWith(CHROME_TOOLS) ? name.slice(CHROME_TOOLS.length) : name.startsWith(VELA_TOOLS) ? VELA + name.slice(VELA_TOOLS.length) : null);

type Input = Record<string, unknown>;
interface Block {
  type?: string;
  text?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: unknown;
}

const blocks = (v: unknown): Block[] => (Array.isArray(v) ? v.map(toRecord) : []);

function steps(tool: string, input: Input): [string, Input][] {
  if (tool !== "browser_batch") return [[tool, input]];
  const actions = Array.isArray(input.actions) ? input.actions : [null];
  return [[tool, {}], ...actions.map(toRecord).map(({ name, input }): [string, Input] => [typeof name === "string" && name !== tool ? name : "", toRecord(input)])];
}

export const toolsIn = (tool: string, input: Input): string[] => steps(tool, input).map(([name]) => name);

const QUOTED = String.raw`"(?:[^"\\\n]|\\.)*"`;
const CONTEXT = new RegExp(String.raw`^\s*Tab Context:(?:\n- Executed on tabId: \d+)?\n- Available tabs:((?:\n  • tabId \d+: ${QUOTED} \(${QUOTED}\))+)(?:\n- Hint: [\s\S]*)?\s*$`);
const REMINDER = /^\s*<system-reminder>[\s\S]*<\/system-reminder>\s*$/;
const TAB = new RegExp(String.raw`^  • tabId (\d+): ${QUOTED} \((${QUOTED})\)$`, "gm");

function siteOf(quoted: string): string {
  try {
    const url = new URL(JSON.parse(quoted) as string);
    return url.host || url.protocol;
  } catch {
    return "";
  }
}

export function chromeTabs() {
  const calls = new Set<string>();
  const sites = new Map<string, string>();
  const tabs = {
    seeRaw(line: string) {
      if (!calls.size && !line.includes(CHROME_TOOLS)) return;
      try {
        tabs.see(JSON.parse(line));
      } catch {
        return;
      }
    },
    see(line: unknown) {
      const { type, message } = toRecord(line);
      if (type !== "assistant" && type !== "user") return;
      for (const b of blocks(toRecord(message).content)) {
        if (b.type === "tool_use" && b.id && b.name?.startsWith(CHROME_TOOLS)) calls.add(b.id);
        if (b.type !== "tool_result" || !b.tool_use_id || !calls.delete(b.tool_use_id)) continue;
        const last = blocks(b.content).filter((c) => c.type === "text" && !REMINDER.test(c.text ?? "")).pop()?.text ?? "";
        sites.clear();
        for (const [, id, url] of (CONTEXT.exec(last)?.[1] ?? "").matchAll(TAB)) sites.set(id!, siteOf(url!));
      }
    },
    site: (tool: string, input: Input) => [...new Set(steps(tool, input).flatMap(([, i]) => ("tabId" in i ? [sites.get(String(i.tabId)) || "not known"] : [])))].join(", "),
  };
  return tabs;
}

const PAGE_HEAD = /^.* \| (\S+)(?: \(screen \d+ of \d+\))?\n<page-/m;
const sessionOf = (input: Input) => (typeof input.session === "string" ? input.session : "");

function velaPages() {
  const calls = new Map<string, string>();
  const sites = new Map<string, string>();
  return {
    see(line: unknown) {
      const { type, message } = toRecord(line);
      if (type !== "assistant" && type !== "user") return;
      for (const b of blocks(toRecord(message).content)) {
        if (b.type === "tool_use" && b.id && b.name?.startsWith(VELA_TOOLS)) calls.set(b.id, sessionOf(toRecord(b.input)));
        const session = b.type === "tool_result" ? calls.get(b.tool_use_id ?? "") : undefined;
        if (session === undefined) continue;
        calls.delete(b.tool_use_id!);
        const said = typeof b.content === "string" ? b.content : blocks(b.content).map((c) => c.text ?? "").join("\n");
        const url = PAGE_HEAD.exec(said)?.[1];
        if (url) sites.set(session, siteOf(JSON.stringify(url)));
      }
    },
    site: (input: Input) => sites.get(sessionOf(input)) ?? "",
  };
}

export function browserTabs() {
  const chrome = chromeTabs();
  const vela = velaPages();
  return {
    seeRaw(line: string) {
      chrome.seeRaw(line);
      if (!line.includes(VELA_TOOLS) && !line.includes("<page-")) return;
      try {
        vela.see(JSON.parse(line));
      } catch {
        return;
      }
    },
    see(line: unknown) {
      chrome.see(line);
      vela.see(line);
    },
    site: (tool: string, input: Input) => (tool.startsWith(VELA) ? vela.site(input) : chrome.site(tool, input)),
  };
}
