import type { SignalFolders } from "./folders";
import { firstCommentOf, firstLine, PLATFORM_LABEL, POST_LIMIT, type Post } from "./model";

const POST_NOTE = `\`\`\`
---
type: post
platform: x
status: draft
idea: up to 8 words
opening: list
drafted_by: assistant
why: |-
  Why this one, in one sentence
media: |-
  The image or recording to make, in one or two sentences
first_comment: |-
  The first comment the user adds under the post right after posting
best_time: |-
  When to post it
hold_back: |-
  An answer to post later, such as the answer to a puzzle
hold_until: |-
  When to post that answer
warning: |-
  What to check before posting
---
The post text and nothing else.
\`\`\``;

const COMMENT_NOTE = `\`\`\`
---
type: post-comment
platform: x
status: draft
to: "@name"
target: "link to the comment or post it answers, or to their profile"
drafted_by: assistant
about: |-
  What they wrote, on one line
why: |-
  Who they are and why it is worth answering, in one or two sentences
options:
  - |-
    The other wording, whole
warning: |-
  What to check before sending, such as a link that would not open
---
The answer or comment you would send and nothing else.
\`\`\``;

export const CHAT_RULE = `Your message in the chat holds only what belongs to no card:

- which days or sites to skip and why (such as no LinkedIn comments or no X post today), the look back, what is new in the lessons, people to connect with, rule or priority changes, and what failed to load.
- Never repeat what a card shows: no text of a post, comment, response or other wording, no first comment, no answer to hold back, no image advice, no time to post, no reason or warning about one card. Luna lists links to the cards under your message by itself.
- When a card needs one more remark, put it in that card's why or warning.`;

export const cardFormat = (folders: SignalFolders) => `Every post draft, comment and answer is a note of its own in ${folders.x !== folders.linkedin ? `the folder of its site, ${folders.x} for X and ${folders.linkedin} for LinkedIn` : folders.x}, named YYYY-MM-DD-short-name.md, and Luna shows it as a card with everything the user needs to post it.

A post draft:

${POST_NOTE}

- platform is x (${POST_LIMIT.x} characters) or linkedin (${POST_LIMIT.linkedin}). opening is list, comparison, question, puzzle, story, mechanism, analogy or other.
- Always write media and first_comment. Write the one word none for a first comment you advise against, and none, then a comma and the reason, when there is no image to make.
- Leave out best_time, hold_back, hold_until, why and warning when there is nothing to say.

A comment on someone's post, or an answer to someone, one note per person:

${COMMENT_NOTE}

- The text of the note is the wording you recommend. options lists every other wording, whole and ready to send. Leave options or warning out when there is none.

Keep the |- after a field and indent its text by two spaces (four in the options list). Quotes, colons and line breaks are then safe.`;

export const cardRules = (folders: SignalFolders) => `These rules come from Luna. They win wherever the routine note, or anything earlier in this chat, says something else, for example to give a first reply, options, an image or a time in the chat, or to leave a field out.

${cardFormat(folders)}

${CHAT_RULE}`;

export const cardLabel = (p: Pick<Post, "kind" | "platform" | "to" | "about" | "idea" | "text">) =>
  p.kind === "post" ? `${PLATFORM_LABEL[p.platform]} draft: ${p.idea || firstLine(p.text, 90)}` : `${PLATFORM_LABEL[p.platform]} ${p.to ? `response to ${p.to}` : `comment: ${firstLine(p.about || p.text, 90)}`}`;

type Card = Pick<Post, "path" | "kind" | "status" | "to" | "target" | "text" | "options" | "first_comment" | "hold_back" | "hold_until" | "media" | "about" | "why" | "warning" | "best_time">;

function textsOn(c: Card): string[] {
  if (c.kind === "comment") return [c.text, ...c.options, c.about, c.why, ...(c.status === "posted" ? [] : [c.warning])];
  const open = c.status === "draft" || c.status === "queued";
  return [
    c.text,
    ...(open || !firstCommentOf(c.first_comment)?.none ? [c.first_comment] : []),
    ...(c.hold_back ? [c.hold_back, c.hold_until] : []),
    ...(open ? [c.why, c.media, c.warning] : []),
    ...(c.status === "draft" ? [c.best_time] : []),
  ];
}

interface Word {
  text: string;
  start: number;
  end: number;
}

interface Range {
  start: number;
  end: number;
}

interface Block extends Range {
  inline: boolean;
}

const WORD = /[\p{L}\p{N}%$€£+]+/gu;
const BLOCKS = /^[ \t]*(`{3,}|~{3,})[^\n]*\n(?:[\s\S]*?\n)??(?:[ \t]*\1[^\n]*(?=\n|$)|(?![\s\S]))|^[ \t]*>[^\n]*(?:\n[ \t]*>[^\n]*)*|`[^`\n]+`/gm;
const CARD_WORDS = new Set("post posts draft drafts option options comment comments reply replies response responses wording text image answer answers send best hold until why warning".split(" "));
const LABELS = new Set([...CARD_WORDS, ..."a b c d s x linkedin twitter first for the to on your new or here is are it time back".split(" ")]);
const LEAD = /^[ \t]*(?:[-*+]\s+|\d+[.)]\s+)?(?:\*\*|__)?([^:\n]{1,40}):/;
const LIST = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/;
const SEVERAL = /\b(?:comments|replies|responses|answers)\b/i;
const REMARK = /^(?:no (?:new )?(?:x|linkedin) (?:posts?|drafts?|comments?|repl(?:y|ies)|responses?|answers?)\b|no (?:new )?(?:posts?|drafts?|comments?|repl(?:y|ies)|responses?|answers?)\b[^.,;]*\b(?:today|on x|on linkedin)\b|nothing (?:new|to (?:answer|post|add)|worth)\b|skipped\b|skip\b.*\btoday\b|(?:the )?(?:x|linkedin) (?:feed|search|page|site|notifications?)\b|(?:could not|couldn[’']t|failed to) (?:load|open|read)\b)/i;
const HOLE = "\u0000";
const MIN_WORDS = 3;

const wordsIn = (text: string): Word[] => [...text.matchAll(WORD)].map((m) => ({ text: m[0].normalize("NFKC").toLowerCase(), start: m.index, end: m.index + m[0].length }));

const isWord = (char: string | undefined) => !!char && /[\p{L}\p{N}]/u.test(char);

function headingLevel(line: string): number {
  const text = line.trim();
  const atx = /^(#{1,6})\s/.exec(text);
  if (atx) return atx[1].length;
  if (/^(?:[-*+]\s+|\d+[.)]\s+)?(\*\*|__)[^*_]+\1:?$/.test(text)) return 7;
  return /:$/.test(text) ? 8 : 0;
}

type Labelled = (words: Word[]) => boolean;

function standsAlone(reply: string, { start, end }: Range, isLabel: Labelled): boolean {
  const before = reply.slice(reply.lastIndexOf("\n", start - 1) + 1, start);
  const after = reply.slice(end).split("\n")[0].trimStart();
  if (isWord([...after][0])) return false;
  const said = wordsIn(before);
  return isLabel(said) || (/:[\s*_]*$/.test(before) && !/\b(?:rule|lesson)/i.test(before) && said.some((w) => w.text === "for" || w.text === "to" || CARD_WORDS.has(w.text)));
}

function renumber(raw: string[], lines: (string | null)[]) {
  const runs = new Map<number, { last: number; next: number; cut: boolean }>();
  let code = false;
  raw.forEach((line, i) => {
    if (/^\s*(?:`{3,}|~{3,})/.test(line)) code = !code;
    const item = /^(\s*)(\d{1,3})[.)]\s/.exec(line);
    if (code || !item) return;
    const depth = item[1].length;
    const n = Number(item[2]);
    for (const d of [...runs.keys()]) if (d > depth) runs.delete(d);
    const before = runs.get(depth);
    const run = before && n === before.last + 1 ? before : { last: n, next: n, cut: false };
    runs.set(depth, run);
    run.last = n;
    if (lines[i] === null) run.cut = true;
    else {
      if (run.cut) lines[i] = lines[i]!.replace(/\d+/, String(run.next));
      run.next++;
    }
  });
}

function unfinished(reply: string, words: Word[], blocks: Block[], isLabel: Labelled): Range[] {
  const held: Range[] = blocks.filter((b) => !b.inline || (words.filter((w) => w.start >= b.start && w.end <= b.end).length >= MIN_WORDS && standsAlone(reply, b, isLabel)));
  const names = (text: string) => {
    const said = wordsIn(text);
    return isLabel(said) && said.some((w) => CARD_WORDS.has(w.text));
  };
  let section = 0;
  let several = false;
  let listed = false;
  let answering = false;
  let paragraph = false;
  let free = false;
  let start = 0;
  for (const line of reply.split("\n")) {
    const end = start + line.length;
    const item = LIST.exec(line)?.[0] ?? "";
    const range = { start: start + item.length, end };
    start = end + 1;
    if (blocks.some((b) => !b.inline && b.start < end && b.end > range.start)) continue;
    const level = headingLevel(line);
    const lead = LEAD.exec(line);
    const named = names(lead?.[1] ?? "");
    if (!line.trim() || item) free = answering = false;
    if (line.trim()) listed = !!item || (listed && /^\s/.test(line));
    free ||= REMARK.test(line.slice(named ? lead![0].length : item.length).replace(/^[\s*_]+/, ""));
    if (names(line) && level) {
      section = section && level === 8 ? section : level;
      several = SEVERAL.test(line);
    } else if (level && level < 8 && level <= section) section = 0;
    else if (section && line.trim() && !free) {
      const open = several && !listed && !answering && (!level || level === 8);
      if (!open) held.push(range);
      else if (lead) held.push({ start: end - line.length + lead[0].length, end });
      answering ||= open && !!lead;
      if (level && !(lead && line.slice(lead[0].length).trim())) several = false;
    }
    paragraph = !!line.trim() && (paragraph || named);
    if (paragraph && !level && !free) held.push(range);
    const open = /^(?:[^`]*`[^`]*`)*[^`]*(`[^`]*)$/.exec(line);
    if (open && end >= reply.length - 1) held.push({ start: end - open[1].length, end });
  }
  return held.filter((h) => h.end > h.start);
}

function begins(form: Word[], words: Word[], blockOf: number[], reply: string): (Range & { count: number })[] {
  const first = Math.max(0, words.length - form.length + 1);
  for (let from = first; from < words.length; from++) {
    const count = words.length - from;
    if (!words.slice(from).every((w, i) => blockOf[from + i] < 0 && (i === count - 1 ? form[i].text.startsWith(w.text) : form[i].text === w.text))) continue;
    const { start } = words[from];
    const before = reply.slice(reply.lastIndexOf("\n", start - 1) + 1, start).trimEnd();
    if (!isWord([...before].pop())) return [{ start, end: reply.length - 1, count }];
  }
  return [];
}

export function withoutCardText(said: string, cards: Card[], writing = false): { text: string; used: string[]; held: boolean } {
  const reply = `${said}\n`;
  const words = wordsIn(reply);
  const blocks: Block[] = [...reply.matchAll(BLOCKS)].map((m) => ({ start: m.index, end: m.index + m[0].length, inline: !m[1] && !/^[ \t]*>/.test(m[0]) }));
  const blockOf = words.map((w) => blocks.findIndex((b) => w.start >= b.start && w.end <= b.end));
  const names = new Set([...LABELS, ...cards.flatMap((c) => wordsIn(c.to).map((w) => w.text))]);
  const isLabel = (list: Word[]) => list.every((w) => names.has(w.text) || /^\d+$/.test(w.text));
  const at = new Map<string, number[]>();
  words.forEach((w, i) => at.set(w.text, [...(at.get(w.text) ?? []), i]));

  const covered = new Map<number, string>();
  const holes: Range[] = [];
  const used = new Set<string>();

  const plainRange = (text: string, form: Word[], from: number, to: number) => {
    let start = words[from].start;
    let end = words[to].end;
    const head = text.slice(0, form[0].start);
    const tail = text.slice(form[form.length - 1].end);
    if (head && reply.slice(0, start).endsWith(head)) start -= head.length;
    if (tail && reply.startsWith(tail, end)) end += tail.length;
    while (/[*_"“'(]/.test(reply[start - 1] ?? "") && /[*_"”')]/.test(reply[end] ?? "")) {
      start--;
      end++;
    }
    const before = reply.slice(0, start).split("\n").pop()!.trimEnd();
    const after = reply.slice(end).split("\n")[0].replace(/^[.,?!;:…]+/, "").trimStart();
    return isWord([...before].pop()) || isWord([...after][0]) ? null : { start, end };
  };

  const texts = cards.flatMap((c) => textsOn(c).map((text) => ({ path: c.path, text: text.trim(), form: wordsIn(text.trim()) })));
  for (const { path, text, form } of texts.filter((t) => t.form.length).sort((a, b) => b.form.length - a.form.length)) {
    for (const from of at.get(form[0].text) ?? []) {
      const to = from + form.length - 1;
      if (to >= words.length || form.some((w, i) => words[from + i].text !== w.text || covered.has(from + i))) continue;
      const block = blockOf[from];
      if (form.some((_, i) => blockOf[from + i] !== block)) continue;
      if (form.length < MIN_WORDS && (block < 0 || blocks[block].inline)) continue;
      if (block < 0) {
        const range = plainRange(text, form, from, to);
        if (!range) continue;
        holes.push(range);
        used.add(path);
      }
      form.forEach((_, i) => covered.set(from + i, path));
    }
  }
  blocks.forEach((b, n) => {
    const inside = words.flatMap((_, i) => (blockOf[i] === n ? [i] : []));
    const found = inside.filter((i) => covered.has(i));
    if (!found.length || !isLabel(inside.filter((i) => !covered.has(i)).map((i) => words[i]))) return;
    holes.push(b);
    found.forEach((i) => used.add(covered.get(i)!));
  });
  let held = false;
  if (writing) {
    const waiting = unfinished(reply, words, blocks, isLabel);
    const begun = texts.flatMap(({ form }) => begins(form, words, blockOf, reply));
    held = waiting.length > 0 || begun.some((b) => b.count >= MIN_WORDS);
    holes.push(...waiting, ...begun);
    const last = said.lastIndexOf("\n") + 1;
    if (last < said.length && isLabel(wordsIn(said.slice(last)).slice(0, -1))) holes.push({ start: last, end: said.length });
  }
  if (!holes.length && !writing) return { text: said, used: [], held };

  const joined: Range[] = [];
  for (const h of holes.sort((a, b) => a.start - b.start)) {
    const before = joined[joined.length - 1];
    if (before && h.start < before.end) before.end = Math.max(before.end, h.end);
    else joined.push({ start: h.start, end: h.end });
  }
  let marked = reply;
  for (const h of joined.reverse()) marked = marked.slice(0, h.start) + HOLE + marked.slice(h.end);
  const links = cards.map((c) => c.target).filter(Boolean);
  const bare = (line: string) => links.reduce((text, url) => text.split(url).join(""), line).split(HOLE).join("");
  const labelled = (line: string) => isLabel(wordsIn(bare(line)));
  const raw = marked.split("\n");
  const lines: (string | null)[] = raw.map((line) => (!line.includes(HOLE) ? line : labelled(line) ? null : line.split(HOLE).join("").replace(/(\S) {2,}/g, "$1 ").trimEnd()));
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    const level = line === null ? 0 : headingLevel(line);
    if (!level || !labelled(line!)) continue;
    let next = i + 1;
    let gone = false;
    while (next < lines.length && !lines[next]?.trim()) gone = lines[next++] === null || gone;
    const below = next < lines.length ? headingLevel(lines[next]!) : 1;
    if ((gone || (writing && next >= lines.length)) && (level >= 7 || (below > 0 && below <= level))) lines[i] = null;
  }
  renumber(raw, lines);
  return { text: lines.filter((l) => l !== null).join("\n").replace(/\n{3,}/g, "\n\n").trim(), used: [...used], held };
}
