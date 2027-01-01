import { siteNote, type SignalFolders } from "./folders";
import { note, splitNote } from "@/lib/obsidian/frontmatter";
import { changeNote, readNoteOrNull } from "@/lib/obsidian/noteFiles";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { idIn, siteOf } from "./model";
import { codeIn, idIn as reelIdIn, INSTAGRAM, reelAt, reelUrl, type Site } from "./reels/model";
import { seenAt } from "./syncPlan";

export const studiedPath = (folders: SignalFolders, site: Site) => siteNote(folders, site, "studied");
const inspirationPath = (folders: SignalFolders) => studiedPath(folders, INSTAGRAM).replace(/_studied\.md$/, "_reel-inspiration.md");

export const MAX_AGE_DAYS = 30;
const TREND_DAYS = 60;
export const MAX_STUDIED_TEXT = 24_000;

const LASTS = ["always", "trend", "passed", "dropped"] as const;
type Lasts = (typeof LASTS)[number];
const TEXTS = ["from", "numbers", "about", "works", "use", "next"] as const;

export interface Studied extends Record<(typeof TEXTS)[number], string> {
  key: string;
  title: string;
  url: string;
  site: Site;
  studied: string;
  posted: string;
  lasts: Lasts;
}

const INTRO = "Posts and reels by other people that did very well, and what you can take from them. Claude adds to this list when it studies, newest first, and never studies a post twice. Keep the headings as they are.";
const SITE_IDS: readonly string[] = ["x", "linkedin", INSTAGRAM];

const lines = (raw: string) => raw.replace(/\r\n/g, "\n");

export const linkSite = (url: string): Site | null => siteOf(url) ?? (codeIn(url) ? INSTAGRAM : null);

export const linkKey = (url: string) => codeIn(url) || (siteOf(url) && idIn(url)) || url.replace(/^(?!.*youtube\.com\/watch)(.*?)[?#].*$/i, "$1").replace(/\/+$/, "").toLowerCase();

function postedOn(url: string): string {
  const site = siteOf(url);
  const id = site ? idIn(url) : reelIdIn(url);
  if (!id) return "";
  return (site ? seenAt(site, id) : reelAt(id)).slice(0, 10);
}

interface Section {
  heading: string;
  raw: string;
}

function sections(body: string): { intro: string; list: Section[] } {
  const [intro, ...rest] = lines(body).split(/^(?=## )/m);
  return intro.startsWith("## ") ? { intro: "", list: [intro, ...rest].map(toSection) } : { intro, list: rest.map(toSection) };
}

const toSection = (raw: string): Section => ({ heading: raw.slice(3).split("\n", 1)[0].trim(), raw: `${raw.trimEnd()}\n` });
const urlIn = (heading: string) => /https?:\/\/[^\s)>\]]+/.exec(heading)?.[0] ?? "";
const keyOf = (heading: string) => linkKey(urlIn(heading) || heading);

function fieldsOf(raw: string): Record<string, string> {
  const fields: Record<string, string> = {};
  let last = "";
  for (const line of raw.split("\n").slice(1)) {
    const found = /^- \**([a-z]+)\**:\**\s*(.*)$/i.exec(line);
    if (found) fields[(last = found[1].toLowerCase())] = found[2].trim();
    else if (last && line.trim()) fields[last] = `${fields[last]} ${line.trim()}`.trim();
  }
  return fields;
}

function toStudied({ heading, raw }: Section): Studied {
  const f = fieldsOf(raw);
  const url = urlIn(heading);
  const site = (f.site ?? "").toLowerCase();
  return {
    ...(Object.fromEntries(TEXTS.map((k) => [k, f[k] ?? ""])) as Record<(typeof TEXTS)[number], string>),
    key: keyOf(heading),
    title: url ? "" : heading,
    url,
    site: linkSite(url) ?? (SITE_IDS.includes(site) ? (site as Site) : INSTAGRAM),
    studied: /^\d{4}-\d{2}-\d{2}/.exec(f.studied ?? "")?.[0] ?? "",
    posted: postedOn(url),
    lasts: LASTS.find((l) => l === (f.lasts ?? "").toLowerCase()) ?? "always",
  };
}

export const linksIn = (text: string) =>
  [...new Set([...text.matchAll(/https:\/\/[^\s<>"')]+/gi)].map(([url]) => {
    const clean = url.replace(/[?#].*$/, "").replace(/[.,;:]+$/, "");
    return codeIn(clean) ? reelUrl(codeIn(clean)) : /(?:^|\.)(?:youtube\.com)\/watch/i.test(clean) ? url : clean;
  }))];

export const bareLink = (url: string) => url.replace(/^https?:\/\/(?:www\.)?/, "").replace(/\/$/, "");

export const isPending = (s: Studied) => s.lasts !== "dropped" && !s.works;

export function readStudied(raw: string | null): Studied[] {
  if (!raw) return [];
  const found = new Map<string, Studied>();
  for (const s of sections(splitNote(raw).body).list.map(toStudied)) {
    const known = found.get(s.key);
    if (!known || (isPending(known) && s.works)) found.set(s.key, s);
  }
  return [...found.values()];
}

export function isOld(s: Studied, today: string): boolean {
  if (s.lasts === "passed") return true;
  const from = s.posted || s.studied;
  return s.lasts === "trend" && !!from && from < addDays(today, -TREND_DAYS);
}

export function shownStudied(list: Studied[], site: Site, today: string): Studied[] {
  const rank = (s: Studied) => (isPending(s) ? 0 : isOld(s, today) ? 2 : 1);
  return list.filter((s) => s.site === site && s.lasts !== "dropped").sort((a, b) => rank(a) - rank(b) || b.studied.localeCompare(a.studied));
}

const sentence = (label: string, text: string) => text && `${label}: ${text}`;

export function studiedText(list: Studied[], site: Site, today: string): string {
  let room = MAX_STUDIED_TEXT;
  return shownStudied(list, site, today)
    .filter((s) => s.works && !isOld(s, today))
    .map((s) => `- ${[s.title || s.from || s.url, s.numbers, s.about, sentence("Why it worked", s.works), sentence("For the user", s.use), sentence("To try", s.next)].filter(Boolean).join(". ").replace(/\.\. /g, ". ")}`)
    .filter((line) => (room -= line.length + 1) >= 0)
    .join("\n");
}

const build = (data: Record<string, unknown>, intro: string, list: Section[]) => note({ ...data, type: "post-studied" }, `${intro.trim() || INTRO}\n\n${list.map((s) => s.raw).join("\n")}`);

const parts = (raw: string | null) => {
  const { data, body } = raw === null ? { data: {}, body: "" } : splitNote(raw);
  return { data, ...sections(body) };
};

export interface NewLink {
  url: string;
  works?: string;
}

export function addStudied(raw: string | null, links: NewLink[], site?: Site): string {
  const { data, intro, list } = parts(raw);
  const kept = list.filter((s) => !(toStudied(s).lasts === "dropped" && links.some((l) => linkKey(l.url) === keyOf(s.heading))));
  const known = new Set(kept.map((s) => keyOf(s.heading)));
  const fresh = links
    .filter((l) => !known.has(linkKey(l.url)) && known.add(linkKey(l.url)))
    .map(({ url, works }) => toSection([`## ${url}`, ...(linkSite(url) || !site ? [] : [`- site: ${site}`]), ...(works ? [`- works: ${works}`] : [])].join("\n")));
  return build(data, intro, [...fresh, ...kept]);
}

export function dropStudied(raw: string | null, key: string): string {
  const { data, intro, list } = parts(raw);
  return build(
    data,
    intro,
    list.map((s) => (keyOf(s.heading) === key ? toSection(`## ${s.heading}\n- site: ${toStudied(s).site}\n- lasts: dropped`) : s)),
  );
}

const OLD_LINK = /^- (https:\/\/[^\s]+?)(?::\s+(.*)|:?\s*)$/;
const MOVED = "These links moved to `_studied.md`.";

export const oldLinks = (raw: string): NewLink[] =>
  lines(splitNote(raw).body)
    .split("\n")
    .flatMap((line) => {
      const m = OLD_LINK.exec(line.trim());
      return m ? [{ url: m[1], works: (m[2] ?? "").trim() }] : [];
    });

export async function readyStudied(folders: SignalFolders, site: Site, links: NewLink[] = []): Promise<Studied[]> {
  const path = studiedPath(folders, site);
  const from = inspirationPath(folders);
  const before = path === studiedPath(folders, INSTAGRAM) ? (await readNoteOrNull(from))?.content : null;
  const old = before ? oldLinks(before) : [];
  const now = (await readNoteOrNull(path))?.content ?? null;
  const added = [...old, ...links];
  const after = now === null || added.length ? (await changeNote(path, (raw) => addStudied(addStudied(raw, old, INSTAGRAM), links, site))).after : now;
  if (old.length) await changeNote(from, (raw) => note(raw ? splitNote(raw).data : {}, `${MOVED}\n`));
  return readStudied(after);
}

export const loadStudied = async (folders: SignalFolders, site: Site): Promise<Studied[]> => {
  const read = async (path: string) => (await readNoteOrNull(path))?.content ?? null;
  const old = site === INSTAGRAM ? await read(inspirationPath(folders)) : null;
  if (old && oldLinks(old).length) return readyStudied(folders, site);
  return readStudied(await read(studiedPath(folders, site)));
};

export const studiedFor = async (folders: SignalFolders, site: Site): Promise<string> => studiedText(await loadStudied(folders, site).catch(() => []), site, toLocalDateStr());
