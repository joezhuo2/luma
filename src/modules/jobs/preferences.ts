export interface Pref {
  section: string;
  label: string;
  value: string;
}

const LINE = /^- ([^:\n]+?):[ \t]*(.*?)[ \t]*$/;
const heading = (line: string) => /^## +(.+?)\s*$/.exec(line)?.[1];
const newline = (text: string) => (text.includes("\r\n") ? "\r\n" : "\n");
const isUnset = (value: string) => /^\((not set|your )/i.test(value);

export function readPrefs(text: string): Pref[] {
  let section = "";
  return text.split(/\r?\n/).flatMap((line) => {
    section = heading(line) ?? section;
    const m = LINE.exec(line);
    return m ? { section, label: m[1]!, value: isUnset(m[2]!) ? "" : m[2]! } : [];
  });
}

const bare = (label: string) => label.replace(/\s*\(.*$/, "").toLowerCase();
export const prefOf = (prefs: Pref[], section: string, label: string) => prefs.find((p) => p.section === section && bare(p.label) === bare(label));

export function setPref(text: string, section: string, label: string, value: string): string {
  const lines = text.split(/\r?\n/);
  const clean = value.replace(/\s+/g, " ").trim() || "(not set)";
  let at = "";
  let end = -1;
  for (let i = 0; i < lines.length; i++) {
    at = heading(lines[i]!) ?? at;
    if (at !== section) continue;
    const m = LINE.exec(lines[i]!);
    if (m && bare(m[1]!) === bare(label)) {
      lines[i] = `- ${m[1]}: ${clean}`;
      return lines.join(newline(text));
    }
    if (lines[i]!.trim()) end = i;
  }
  const line = `- ${label}: ${clean}`;
  if (end >= 0) {
    lines.splice(end + 1, 0, line);
    return lines.join(newline(text));
  }
  return [text.trimEnd(), "", `## ${section}`, line, ""].join(newline(text)).trimStart();
}

export function readList(text: string, section: string): string {
  let at = "";
  return text
    .split(/\r?\n/)
    .flatMap((line) => {
      const title = heading(line);
      at = title ?? at;
      return !title && at === section && line.startsWith("- ") && line !== "- (none set)" ? line.slice(2).trim() : [];
    })
    .join("\n");
}

export function setList(text: string, section: string, value: string): string {
  if (readList(text, section) === value.trim()) return text;
  const items = value.split("\n").map((l) => l.replace(/^\s*-\s+/, "").trim()).filter(Boolean);
  const bullets = (items.length ? items : ["(none set)"]).map((i) => `- ${i}`);
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => heading(l) === section);
  if (start < 0) return [text.trimEnd(), "", `## ${section}`, ...bullets, ""].join(newline(text));
  const next = lines.findIndex((l, i) => i > start && heading(l));
  const end = next < 0 ? lines.length : next;
  const first = lines.findIndex((l, i) => i > start && i < end && l.startsWith("- "));
  const kept = lines.slice(start + 1, end).filter((l) => !l.startsWith("- "));
  const before = first < 0 ? 0 : first - start - 1;
  return [...lines.slice(0, start + 1), ...kept.slice(0, before), ...bullets, ...kept.slice(before), ...lines.slice(end)].join(newline(text));
}

export function readFeeds(json: string): string | null {
  try {
    const feeds = JSON.parse(json || "{}") as Record<string, unknown>;
    if (!Object.values(feeds).every((v) => Array.isArray(v) && v.every((x) => typeof x === "string" && !x.includes(",")))) return null;
    return Object.entries(feeds)
      .map(([name, list]) => `${name}: ${(list as string[]).join(", ")}`)
      .join("\n");
  } catch {
    return null;
  }
}

export function writeFeeds(text: string): string {
  const feeds: Record<string, string[]> = {};
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const m = /^\s*([a-z]+)\s*:(.*)$/i.exec(line);
    if (!m) throw new Error(`"${line.trim().slice(0, 40)}" has to look like greenhouse: stripe, figma`);
    const name = m[1]!.toLowerCase();
    feeds[name] = [...(feeds[name] ?? []), ...m[2]!.split(",").map((c) => c.trim()).filter(Boolean)];
  }
  return `${JSON.stringify(feeds, null, 2)}\n`;
}
