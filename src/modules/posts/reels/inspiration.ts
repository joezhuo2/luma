import { note, splitNote } from "@/lib/obsidian/frontmatter";
import { codeIn } from "./model";

export const inspirationPath = (folder: string) => `${folder}/_reel-inspiration.md`;

export interface Inspiration {
  url: string;
  finding: string;
}

const LINE = /^- (https:\/\/[^\s]+?)(?::\s+(.*)|:?\s*)$/;
const INTRO = "Reels to learn from. Claude writes what makes each one work after its link.";

const bodyOf = (raw: string | null) => (raw === null ? { data: {}, body: `${INTRO}\n` } : splitNote(raw));

export const readInspiration = (raw: string | null): Inspiration[] =>
  raw === null
    ? []
    : splitNote(raw)
        .body.replace(/\r\n/g, "\n")
        .split("\n")
        .flatMap((line) => {
          const m = LINE.exec(line.trim());
          return m ? [{ url: m[1], finding: (m[2] ?? "").trim() }] : [];
        });

export const linksIn = (text: string) =>
  [...new Set([...text.matchAll(/https:\/\/[^\s<>"')]+/gi)].map(([url]) => {
    const clean = url.replace(/[?#].*$/, "").replace(/[.,;:]+$/, "");
    return codeIn(clean) ? `https://www.instagram.com/reel/${codeIn(clean)}/` : /(?:^|\.)(?:youtube\.com)\/watch/i.test(clean) ? url : clean;
  }))];

export function addInspiration(raw: string | null, urls: string[]): string {
  const { data, body } = bodyOf(raw);
  const known = new Set(readInspiration(raw).map((i) => i.url));
  const fresh = urls.filter((u) => !known.has(u));
  return note({ ...data, type: "reel-inspiration" }, `${body.trimEnd()}\n${body.trimEnd().split("\n").pop()?.startsWith("- ") ? "" : "\n"}${fresh.map((u) => `- ${u}`).join("\n")}\n`);
}

export function dropInspiration(raw: string | null, url: string): string {
  const { data, body } = bodyOf(raw);
  return note(
    data,
    body
      .replace(/\r\n/g, "\n")
      .split("\n")
      .filter((line) => LINE.exec(line.trim())?.[1] !== url)
      .join("\n"),
  );
}
