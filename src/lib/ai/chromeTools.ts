export const CHROME_TOOLS = "mcp__claude-in-chrome__";

type Input = Record<string, unknown>;
interface Block {
  type?: string;
  text?: string;
  id?: string;
  name?: string;
  tool_use_id?: string;
  content?: unknown;
}

const obj = (v: unknown): Input => (v && typeof v === "object" ? (v as Input) : {});
const blocks = (v: unknown): Block[] => (Array.isArray(v) ? v.map(obj) : []);

function steps(tool: string, input: Input): [string, Input][] {
  if (tool !== "browser_batch") return [[tool, input]];
  const actions = Array.isArray(input.actions) ? input.actions : [null];
  return [[tool, {}], ...actions.map(obj).map(({ name, input }): [string, Input] => [typeof name === "string" && name !== tool ? name : "", obj(input)])];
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
      const { type, message } = obj(line);
      if (type !== "assistant" && type !== "user") return;
      for (const b of blocks(obj(message).content)) {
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
