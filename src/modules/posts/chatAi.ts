import { fetchVaultNotes } from "@/hooks/useVault";
import { fetchGithubActivity } from "@/lib/orbit/activity";
import { parseJsonReply, type AiContentPart, type AiMessage, type AskAiInput } from "@/lib/ai/ai";
import { MAX_IMAGES } from "@/lib/ai/chatImages";
import type { AssistantAi } from "@/lib/settings/assistantSettings";
import { changeNote, readNoteOrNull, type NoteChange } from "@/lib/obsidian/noteFiles";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { createNote, formatWhen, localNow, timeOf } from "@/modules/jobs/noteBody";
import { DATA_RULE, wrap } from "@/modules/jobs/prompt";
import type { AskSource, AskTurn } from "@/modules/observatory/aiAsk";
import { imagePart, type AiImage } from "@/modules/observatory/aiImages";
import { CHAT_RULE, cardLabel, withoutCardText } from "./answerCards";
import { readComments, commentsPath, type Comment } from "./comments";
import { numbers, numbersText, readLessons } from "./lessons";
import { editPost, EMPTY_POST, firstLine, noteId, OPENINGS, PLATFORM_LABEL, PLATFORMS, POST_LIMIT, postFrom, postNote, postSlug, repairNote, reword, siteOf, toOpening, type Opening, type Platform, type Post, type PostFields } from "./model";
import { activityText, CHECK_RULE, checkedNumbers, CHECKED_SHAPE, extra, fitsPlatform, LINKEDIN_RULE, MAX_RULES, noDashes, postLine, ruleList, sentText, SKILL_RULE, str, unknownNumbers, VOICE } from "./postsAi";
import { reelLabel, reelsHome } from "./reels/model";
import { readReel } from "./reels/useReels";
import { readReplies, repliesPath, replyId, postOf, type Reply } from "./replies";
import { NOTIFICATIONS, PRIORITIES_FILE } from "./routine";
import { cleanRule, readRules } from "./rules";
import { loadStudied, MAX_STUDIED_TEXT, studiedText, type Studied } from "./studied";
import { isAnswerNote, isPostNote, lessonsPath, loadPosts, readGuides } from "./usePosts";
import { errorText } from "@/lib/values";

const FENCE = "```luna";
const MAX_ACTIONS = 20;
const MAX_TURNS = 24;
const ACTIVITY_MS = 10 * 60_000;

export interface Studio {
  folder: string;
  paths: string[];
  posts: Post[];
  answers: Post[];
  comments: Comment[];
  replies: Reply[];
  rules: string[];
  lessons: string;
  priorities: string;
  facts: string;
  guides: { path: string; text: string }[];
  studied: Studied[];
}

let recent: { at: number; day: string; facts: string } | null = null;

export async function recentWork(): Promise<string> {
  const day = toLocalDateStr();
  if (recent?.day === day && Date.now() - recent.at < ACTIVITY_MS) return recent.facts;
  const facts = await fetchGithubActivity(addDays(day, -6), day).then(activityText, () => null);
  if (facts === null) return "";
  recent = { at: Date.now(), day, facts };
  return facts;
}

export async function readStudio(folder: string, guides: string[]): Promise<Studio> {
  const read = async (path: string) => (await readNoteOrNull(path))?.content ?? null;
  const notes = await fetchVaultNotes();
  const [all, comments, replies, learned, priorities, facts, guideTexts, studied] = await Promise.all([
    loadPosts(notes.filter((n) => isPostNote(n) || isAnswerNote(n))),
    read(commentsPath(folder)),
    read(repliesPath(folder)),
    read(lessonsPath(folder)),
    read(`${folder}/${PRIORITIES_FILE}`),
    recentWork(),
    readGuides(guides),
    loadStudied(folder).catch(() => []),
  ]);
  return {
    folder,
    paths: notes.map((n) => n.path),
    posts: all.filter((p) => p.kind === "post"),
    answers: all.filter((p) => p.kind === "comment"),
    comments: readComments(comments),
    replies: readReplies(replies),
    rules: readRules(learned),
    lessons: readLessons(learned).learned,
    priorities: priorities ?? "",
    facts,
    guides: guideTexts,
    studied,
  };
}

const newest = <T extends { date: string }>(list: T[]) => list.slice().sort((a, b) => b.date.localeCompare(a.date));

const draftText = (p: Post) =>
  [
    `id ${noteId(p.path)}, ${PLATFORM_LABEL[p.platform]} ${p.kind === "comment" ? `comment${p.to ? ` to ${p.to}` : ""}` : "post"}, ${p.status}${p.status === "queued" ? ` for ${p.scheduled}` : ""}`,
    p.about && `Answers: ${firstLine(p.about, 300)}`,
    p.text,
    ...p.options.filter((o) => o !== p.text).map((o) => `Other wording: ${o}`),
    p.first_comment && `First comment: ${p.first_comment}`,
    p.media && `Image: ${p.media}`,
    p.hold_back && `Held back${p.hold_until ? ` until ${p.hold_until}` : ""}: ${p.hold_back}`,
  ]
    .filter(Boolean)
    .join("\n");

const replyText = (r: Reply, s: Studio) => {
  const post = postOf(r, s.posts);
  return `id ${replyId(r)}, ${PLATFORM_LABEL[r.platform]}, ${r.at}, from ${r.from}${post ? `, under "${firstLine(post.text, 120)}"` : ""}\n${r.text.slice(0, 1000)}`;
};

const commentLine = (c: Comment) => `${c.at.slice(0, 10)} ${PLATFORM_LABEL[c.platform]}${c.to ? ` to ${c.to}` : ""}${c.views === null ? "" : `, ${c.views} views`}${c.likes === null ? "" : `, ${c.likes} likes`}\n${c.text.slice(0, 400)}`;

function studioText(s: Studio): string {
  const open = [...s.posts, ...s.answers].filter((p) => p.status === "draft" || p.status === "queued");
  const waiting = s.replies.filter((r) => r.state === "open");
  return [
    s.priorities && wrap("priorities", s.priorities, 4000),
    s.rules.length && wrap("rules", ruleList(s.rules), MAX_RULES),
    s.lessons && wrap("lessons", s.lessons, 5000),
    wrap("facts", s.facts, 12_000),
    wrap("numbers", numbersText(numbers(s.posts)), 4000),
    wrap("posts", newest(s.posts.filter((p) => p.status === "posted")).slice(0, 40).map(postLine).join("\n\n"), 24_000),
    wrap("drafts", newest(open).slice(0, 40).map(draftText).join("\n\n"), 24_000),
    waiting.length && wrap("replies", waiting.slice(0, 40).map((r) => replyText(r, s)).join("\n\n"), 16_000),
    s.comments.length && wrap("comments", s.comments.slice(0, 20).map(commentLine).join("\n\n"), 8000),
    ...s.guides.map((n) => wrap("note", `${n.path}\n${n.text}`, 6000)),
  ]
    .filter(Boolean)
    .join("\n\n");
}

const studiedPart = (s: Studio, platform: Platform) => {
  const text = studiedText(s.studied, platform, toLocalDateStr());
  return text && wrap("studied", text, MAX_STUDIED_TEXT);
};

const CODE_RULES = [
  "What you can do before you answer:",
  "- Read the notes of the user's vault, which is your folder, and the project folders you were given. When you have Chrome, read pages there: open, read and close them, on x.com, linkedin.com, github.com and links the user gives you. Never post, send, like, follow or submit anything there: the user does that. Read GitHub with `gh api`. You cannot change a file: the block below saves things.",
  `- ${SKILL_RULE}`,
  `- ${LINKEDIN_RULE}`,
  `- When the user asks about new comments, replies, mentions or notifications, or whom to answer: ${NOTIFICATIONS} Save each answer with "reply" when the person is in <replies>, else with "comment".`,
  "- Only your last message is shown, so write the whole answer and the block there, after your last tool.",
];

const chatSystem = (platform: Platform, now: Date, code = false) =>
  [
    "You are the chat inside The Signal, the user's own studio for X and LinkedIn posts. You answer questions about how their posts, comments and replies did, and you write posts, comments and responses with them.",
    DATA_RULE,
    `It is ${now.toLocaleDateString("en-US", { weekday: "long" })} ${localNow(now)}. The user is looking at ${PLATFORM_LABEL[platform]}, so write for ${PLATFORM_LABEL[platform]} unless they say otherwise.`,
    "How to answer:",
    "- Short and direct, in plain words. Use the real numbers and name the post you mean. Say so when the numbers are too few to tell.",
    "- <posts> are published, <drafts> are not, <replies> are people waiting for an answer, <comments> are what the user wrote under other people's posts, <facts> is their work of the last 7 days, <studied> is what other people's best posts can teach them: borrow structure from it, never words or numbers.",
    ...(code ? CODE_RULES : []),
    "Rules for everything you write for them:",
    code
      ? "- Claim only what <facts>, their posts, the user in this chat, or a note, page or repository you read says. Never invent a number, a result, a reason or a feeling. When something is missing, look it up, and ask only for what the user alone can know."
      : "- Claim only what <facts>, their posts or the user in this chat says. Never invent a number, a result, a reason or a feeling. When something is missing, ask.",
    ...(code ? [`- ${CHECK_RULE} A number the user gave you may stay when no source has it.`] : []),
    `- ${VOICE}`,
    "- The first line of a post has to work alone.",
    `- X posts, comments and responses: aim for under ${POST_LIMIT.x} characters. LinkedIn posts: 400 to 1300 characters with blank lines between short paragraphs. LinkedIn comments: under 600.`,
    "- Follow <rules>, then <lessons>.",
    "You cannot publish anything. To save or change something in The Signal, end your answer with one block like this and nothing after it:",
    `${FENCE}`,
    `[{"do": "post", "platform": "x", "idea": "label of up to 8 words", "opening": "${OPENINGS.join("|")}", "text": "...", "media": "...", "first_comment": "..."}]`,
    "```",
    "The block is a JSON array of any of these:",
    '- {"do": "post", "platform": "x" or "linkedin", "idea", "opening", "text", "media", "first_comment", "best_time"?, "hold_back"?, "hold_until"?, "why"?, "warning"?} saves a new post draft. media is the image or recording to make, or none on X, then a comma and the reason. first_comment is what the user adds under the post right after posting, or none. best_time is when to post it. hold_back is an answer to post later, and hold_until is when. why and warning are remarks about this post only.',
    '- {"do": "reply", "id": id from <replies>, "text", "options"?, "why"?, "warning"?} saves a response to that person. text is the wording you recommend, options is an array of other whole wordings, why says why it is worth answering, and warning what to check before sending.',
    '- {"do": "comment", "platform", "to": who, "link": link to their post when known, "about": what they wrote, "text", "options"?, "why"?, "warning"?} saves a comment on someone else\'s post.',
    '- {"do": "edit", "id": id from <drafts>, "text"?, "status"?: "draft", "queued" or "dropped", "scheduled"?: "YYYY-MM-DDTHH:MM", and any other field above that its kind has} changes a saved draft. queued needs a time that is still ahead, and only posts can be queued. options is only for comments and responses, and media, first_comment, best_time, hold_back and hold_until only for posts. text is always the whole new text.',
    '- {"do": "rule", "text": one short sentence} offers a rule for every later draft. Offer it when the user corrects your writing in a way that should last, and never for a one-off wish.',
    ...(code ? [`- Every item that has a text with numbers in it also takes ${CHECKED_SHAPE}. List only numbers you really found at their source today.`] : []),
    "Use the block only when the user asked for something to be written or changed, or when you offer a rule. Never say something is posted.",
    CHAT_RULE,
  ].join("\n");

const HOSTS = /^https:\/\/(?:[\w-]+\.)?(?:x\.com|twitter\.com|linkedin\.com)\//i;

const POST_EXTRAS = ["media", "first_comment", "best_time", "hold_back", "hold_until", "why", "warning"] as const;
const COMMENT_EXTRAS = ["why", "warning"] as const;

type Extras = Partial<Pick<PostFields, (typeof POST_EXTRAS)[number] | "options">>;

export type ChatAction =
  | { do: "post"; platform: Platform; idea: string; opening: Opening; text: string; extras?: Extras; checked?: string }
  | { do: "comment"; platform: Platform; to: string; link: string; about: string; text: string; extras?: Extras; checked?: string }
  | { do: "reply"; id: string; text: string; extras?: Extras; checked?: string }
  | { do: "edit"; id: string; text: string; extras?: Extras; checked?: string; status: "draft" | "queued" | "dropped" | null; scheduled: string }
  | { do: "rule"; text: string };

/** What to show, and the block of changes when it has started. */
export function splitReply(text: string): { shown: string; block: string | null } {
  const at = text.indexOf(FENCE);
  if (at >= 0) return { shown: text.slice(0, at).trimEnd(), block: text.slice(at + FENCE.length) };
  return { shown: text.replace(/`{1,3}(?:l(?:u(?:m)?)?)?$/, ""), block: null };
}

function extrasOf(a: Record<string, unknown>, kind: "post" | "comment" | "any"): { extras?: Extras; checked?: string } {
  const names = kind === "comment" ? COMMENT_EXTRAS : POST_EXTRAS;
  const extras: Extras = Object.fromEntries(names.flatMap((k) => (extra(a[k]) ? [[k, extra(a[k])]] : [])));
  const options = kind !== "post" && Array.isArray(a.options) ? a.options.map(extra).filter(Boolean).slice(0, 5) : [];
  if (options.length) extras.options = options;
  const checked = checkedNumbers(a.checked);
  return { ...(Object.keys(extras).length && { extras }), ...(checked && { checked }) };
}

function extrasFor(kind: Post["kind"], all: Extras = {}): { extras: Extras; left: boolean } {
  const names: readonly string[] = kind === "post" ? POST_EXTRAS : [...COMMENT_EXTRAS, "options"];
  const kept = Object.entries(all).filter(([k]) => names.includes(k));
  return { extras: Object.fromEntries(kept), left: kept.length < Object.keys(all).length };
}

export function parseActions(block: string, platform: Platform): ChatAction[] {
  const parsed = parseJsonReply<unknown>(block);
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list.slice(0, MAX_ACTIONS).flatMap((v): ChatAction[] => {
    if (!v || typeof v !== "object") return [];
    const a = v as Record<string, unknown>;
    const text = noDashes(str(a.text));
    const site = PLATFORMS.find((p) => p === str(a.platform).toLowerCase()) ?? platform;
    const link = HOSTS.test(str(a.link)) ? str(a.link) : "";
    const on = siteOf(link) ?? site;
    const id = typeof a.id === "number" ? String(a.id) : str(a.id);
    switch (a.do) {
      case "post":
        return fitsPlatform(site, text) ? [{ do: "post", platform: site, idea: noDashes(str(a.idea)).replace(/\s+/g, " ").slice(0, 100), opening: toOpening(a.opening), text, ...extrasOf(a, "post") }] : [];
      case "comment":
        return fitsPlatform(on, text) ? [{ do: "comment", platform: on, to: str(a.to).replace(/\s+/g, " ").slice(0, 80), link, about: str(a.about).slice(0, 1000), text, ...extrasOf(a, "comment") }] : [];
      case "reply":
        return id && text ? [{ do: "reply", id, text, ...extrasOf(a, "comment") }] : [];
      case "edit": {
        const status = (["draft", "queued", "dropped"] as const).find((s) => s === a.status) ?? null;
        const scheduled = timeOf(a.scheduled);
        const more = extrasOf(a, "any");
        return id && (text || status || scheduled || more.extras) ? [{ do: "edit", id, text, status, scheduled, ...more }] : [];
      }
      case "rule":
        return cleanRule(text) ? [{ do: "rule", text: cleanRule(text) }] : [];
      default:
        return [];
    }
  });
}

export interface Applied {
  changes: NoteChange[];
  refs: AskSource[];
  problems: string[];
}

export const draftRef = (path: string, p: PostFields, text: string): AskSource => ({ key: path, code: p.kind, label: cardLabel({ ...p, text }) });

async function readCard(path: string): Promise<Post | null> {
  const raw = (await readNoteOrNull(path))?.content;
  if (!raw) return null;
  const fixed = repairNote(raw);
  return postFrom(path, fixed ? (await changeNote(path, (now) => (now && repairNote(now)) ?? now ?? fixed)).after : raw);
}

export const cardKeys = (sources: AskSource[]) => sources.flatMap((s) => (s.code === "rule" ? [] : [s.key]));

export const readCards = async (paths: Iterable<string>): Promise<Post[]> => (await Promise.all([...new Set(paths)].map((path) => readCard(path).catch(() => null)))).filter((p): p is Post => !!p);

export async function settled(text: string, sources: AskSource[], earlier: string[]): Promise<Pick<AskTurn, "text" | "sources">> {
  const cards = await readCards([...earlier, ...cardKeys(sources)]);
  const { text: left, used } = withoutCardText(text, cards);
  const all = [...sources, ...cards.filter((c) => used.includes(c.path) && !sources.some((s) => s.key === c.path)).map((c) => draftRef(c.path, c, c.text))];
  return { text: left || "Done.", ...(all.length && { sources: all }) };
}

export async function draftRefs(folder: string, paths: Iterable<string>): Promise<AskSource[]> {
  const drafts = [...paths].filter((p) => p.startsWith(`${folder}/`) && !p.split("/").pop()!.startsWith("_"));
  const [cards, reels] = await Promise.all([readCards(drafts), Promise.all(drafts.filter((p) => p.startsWith(`${reelsHome(folder)}/`)).map((p) => readReel(p).catch(() => null)))]);
  return [...cards.map((p) => draftRef(p.path, p, p.text)), ...reels.flatMap((r) => (r ? [{ key: r.path, code: "reel", label: reelLabel(r) }] : []))];
}

export async function applyActions(actions: ChatAction[], s: Studio, said: string, now: Date): Promise<Applied> {
  const done: Applied = { changes: [], refs: [], problems: [] };
  const paths = [...s.paths];
  let known = "";
  const add = async (fields: PostFields, text: string, slug: string) => {
    const after = postNote(fields, text);
    const path = await createNote(s.folder, slug, after, paths);
    paths.push(path);
    done.changes.push({ path, before: null, after });
    done.refs.push(draftRef(path, fields, text));
  };
  const edit = async (post: Post, fields: Partial<PostFields>, text: string, label: string) => {
    done.changes.push(await changeNote(post.path, (raw) => editPost(raw, { ...fields, ...((text || fields.first_comment || fields.hold_back || fields.options) && { check: unknownNumbers(sentText({ ...post, ...fields, text: text || post.text }), known) }) }, text || undefined)));
    done.refs.push({ key: post.path, code: "edit", label: `${label}: ${cardLabel({ ...post, text: text || post.text })}` });
  };
  const today = toLocalDateStr(now);
  const facts = `${studioText(s)}\n${said}`;
  for (const a of actions) {
    known = `${facts}\n${(a.do !== "rule" && a.checked) || ""}`;
    try {
      if (a.do === "rule") done.refs.push({ key: a.text, code: "rule", label: a.text });
      else if (a.do === "post") {
        const fields: PostFields = { ...EMPTY_POST, platform: a.platform, idea: a.idea, opening: a.opening, drafted_by: "assistant", check: unknownNumbers(sentText({ text: a.text, ...a.extras }), known), ...a.extras };
        await add(fields, a.text, postSlug(fields, a.text, today));
      } else if (a.do === "comment") {
        const fields: PostFields = { ...EMPTY_POST, kind: "comment", platform: a.platform, to: a.to, target: a.link, about: a.about, drafted_by: "assistant", check: unknownNumbers(sentText({ text: a.text, ...a.extras }), known), ...a.extras };
        await add(fields, a.text, postSlug({ idea: `comment ${a.to}` }, a.text, today));
      } else if (a.do === "reply") {
        const reply = s.replies.find((r) => replyId(r) === a.id);
        if (!reply) {
          done.problems.push("A response was written for someone who is not in your replies.");
          continue;
        }
        if (!fitsPlatform(reply.platform, a.text)) {
          done.problems.push(`The response to ${reply.from} is too long.`);
          continue;
        }
        const old = answerTo(reply, s.answers);
        if (old) await edit(old, { options: [], why: "", warning: "", ...a.extras }, a.text, "Changed");
        else {
          const fields = { ...answerFields(reply, unknownNumbers(sentText({ text: a.text, ...a.extras }), known)), ...a.extras };
          await add(fields, a.text, postSlug({ idea: `response ${reply.from}` }, a.text, today));
        }
      } else {
        const post = [...s.posts, ...s.answers].find((p) => noteId(p.path) === a.id && p.status !== "posted");
        if (!post) {
          done.problems.push("A change was meant for a draft that is not there any more.");
          continue;
        }
        if (a.text && !fitsPlatform(post.platform, a.text)) {
          done.problems.push(`The new text is too long for ${PLATFORM_LABEL[post.platform]}.`);
          continue;
        }
        const { extras, left } = extrasFor(post.kind, a.extras);
        if (left) done.problems.push(post.kind === "post" ? "A post has one wording, so the other wordings were left out." : "A comment has no image, first comment, time or held back answer, so that part was left out.");
        const more = Object.keys(extras).length > 0;
        if (!a.text && !a.status && !a.scheduled && !more) continue;
        const queue = a.status === "queued" || (!a.status && !!a.scheduled);
        const scheduled = a.scheduled || post.scheduled;
        if (queue && (post.kind === "comment" || scheduled <= localNow(now))) {
          done.problems.push(post.kind === "comment" ? "Only posts can be queued." : "The time to queue it for has passed.");
          if (!a.text && !more) continue;
        }
        const canQueue = queue && post.kind === "post" && scheduled > localNow(now);
        const fields: Partial<PostFields> = canQueue ? { status: "queued", scheduled } : a.status && a.status !== "queued" ? { status: a.status, scheduled: "" } : {};
        if (a.text) fields.options = reword(post, a.text);
        Object.assign(fields, extras);
        await edit(post, fields, a.text, canQueue ? `Queued for ${formatWhen(scheduled)}` : fields.status === "dropped" ? "Dropped" : "Changed");
      }
    } catch (err) {
      done.problems.push(errorText(err));
    }
  }
  return done;
}

export const answerTo = (reply: Pick<Reply, "url">, answers: Post[]) => answers.find((a) => a.status === "draft" && a.target === reply.url);

export const answerFields = (reply: Reply, check: string[] = [], by = "assistant"): PostFields => ({ ...EMPTY_POST, kind: "comment", platform: reply.platform, to: reply.from, target: reply.url, about: reply.text, drafted_by: by, check });

const saved = (refs: AskSource[]) => refs.map((r) => (r.code === "rule" ? `[Offered as a rule: ${r.label}]` : `[Saved as ${noteId(r.key)}. ${r.label}]`)).join("\n");

const lastTurns = (turns: AskTurn[]) => {
  const kept = turns.slice(-MAX_TURNS);
  while (kept[0]?.role === "assistant") kept.shift();
  return kept;
};

const turnText = (t: AskTurn) => [t.text, t.sources?.length ? saved(t.sources) : ""].filter(Boolean).join("\n\n") || "Done.";

/** The newest images of a chat, oldest first. */
export const chatPictures = (turns: AskTurn[]) => lastTurns(turns).flatMap((t) => t.images ?? []).slice(-MAX_IMAGES);

export function chatInput(ai: AssistantAi, s: Studio, turns: AskTurn[], platform: Platform, now: Date, pictures: Record<string, AiImage> = {}): AskAiInput {
  const messages: AiMessage[] = lastTurns(turns).map((t, i) => {
    const text = i ? turnText(t) : `${[studioText(s), studiedPart(s, platform)].filter(Boolean).join("\n\n")}\n\nThe user says:\n${turnText(t)}`;
    const shown = (t.images ?? []).flatMap((path): AiContentPart[] => (pictures[path] ? [imagePart(pictures[path])] : []));
    return { role: t.role, content: shown.length ? [{ type: "text", text }, ...shown] : text };
  });
  return { ...ai, system: chatSystem(platform, now), messages, maxTokens: 8000 };
}

export function chatRunPrompt(s: Studio, turns: AskTurn[], platform: Platform, now: Date): string {
  const kept = lastTurns(turns);
  const pictures = chatPictures(turns);
  const line = (t: AskTurn) => {
    const at = (t.images ?? []).flatMap((path) => (pictures.includes(path) ? [`image ${pictures.indexOf(path) + 1}`] : []));
    return `${turnText(t)}${at.length ? `\n[Attached: ${at.join(", ")}]` : ""}`;
  };
  const before = kept.slice(0, -1).map((t) => `${t.role === "user" ? "The user" : "You"}:\n${line(t)}`);
  return [chatSystem(platform, now, true), studioText(s), studiedPart(s, platform), before.length ? `The chat so far:\n\n${before.join("\n\n")}` : "", `The user says now:\n${line(kept[kept.length - 1]!)}`].filter(Boolean).join("\n\n");
}

export function answersInput(ai: AssistantAi, s: Studio, replies: Reply[], platform: Platform): AskAiInput {
  const system = [
    `You write the user's responses to people who commented on their ${PLATFORM_LABEL[platform]} posts.`,
    DATA_RULE,
    "- Answer what the person said or asked, like one person talking to another. One to three short sentences, never a pitch, never only a thank you when there is something to answer.",
    "- Claim only what <facts> or the user's own posts say. Never invent a number, a result or a reason. When you do not know, say what you would check or ask back.",
    `- ${VOICE} No hashtags. Under ${platform === "x" ? POST_LIMIT.x : 600} characters.`,
    "- Follow <rules>.",
    `Reply with JSON only: an array of {"id": id from <replies>, "text": string, "options": string[], "why": string, "warning": string, ${CHECKED_SHAPE}}. text is the wording you recommend, options holds one other whole wording that says something different, why is one short sentence on why it is worth answering, and warning is what to check before sending, or empty. Leave a person out when the comment is spam or needs no answer.`,
  ].join("\n");
  const parts = [
    wrap("replies", replies.map((r) => replyText(r, s)).join("\n\n"), 24_000),
    wrap("posts", replies.flatMap((r) => postOf(r, s.posts) ?? []).filter((p, i, all) => all.indexOf(p) === i).map((p) => p.text).join("\n\n---\n\n"), 16_000),
    s.rules.length && wrap("rules", ruleList(s.rules), MAX_RULES),
    wrap("facts", s.facts, 8000),
    s.comments.length && wrap("comments", `How the user writes comments:\n\n${s.comments.slice(0, 10).map((c) => c.text.slice(0, 400)).join("\n\n")}`, 5000),
  ].filter(Boolean);
  return { ...ai, system, messages: [{ role: "user", content: `Write the responses.\n\n${parts.join("\n\n")}` }], maxTokens: 8000 };
}

export function parseAnswers(reply: string, replies: Reply[]): ChatAction[] {
  const parsed = parseJsonReply<unknown>(reply);
  const list = Array.isArray(parsed) ? parsed : [];
  return replies.flatMap((r): ChatAction[] => {
    const found = list.find((v) => v && typeof v === "object" && String((v as Record<string, unknown>).id) === replyId(r)) as Record<string, unknown> | undefined;
    const text = noDashes(str(found?.text));
    return text ? [{ do: "reply", id: replyId(r), text, ...extrasOf(found!, "comment") }] : [];
  });
}

