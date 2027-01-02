import { isInside, postFolders, siteNote, type SignalFolders } from "./folders";
import { fetchVaultNotes } from "@/hooks/useVault";
import { changeNote, readNoteOrNull } from "@/lib/obsidian/noteFiles";
import { toLocalDateStr } from "@/lib/utils";
import { readComments, type Comment } from "./comments";
import { lessonsNote } from "./lessons";
import { idIn, noteId, PLATFORM_LABEL, type Platform, type Post } from "./model";
import { replyId } from "./replies";
import { isPostNote, loadPosts } from "./usePosts";

export const MAX_TO_ANALYSE = 150;
const GREW = 1.5;
const MORE_VIEWS = 50;
const MORE_LIKES = 5;

const ANALYSIS_NOTE = `---
type: post-analysis
---
What Run today found in each post and comment, with the numbers it had then. A line is written again only when its numbers jump or new comments arrive. Delete a line to have it looked at again.
`;

interface Counts {
  views: number;
  likes: number;
  comments: number;
}

interface Item extends Counts {
  id: string;
  platform: Platform;
  at: string;
  where: string;
}

const countsText = (c: Counts) => `${c.views} views, ${c.likes} likes, ${c.comments} comments`;

function readAnalysed(raw: string | null): Map<string, Counts> {
  return new Map([...(raw ?? "").matchAll(/^- `?(\S+) · (\d+) views, (\d+) likes, (\d+) comments/gm)].map(([, id, views, likes, comments]) => [id, { views: Number(views), likes: Number(likes), comments: Number(comments) }]));
}

const jumped = (before: number, now: number, least: number) => now - before >= least && now >= before * GREW;

function whyAgain(before: Counts | undefined, now: Counts): string | null {
  if (!before) return "new";
  const why = [
    jumped(before.views, now.views, MORE_VIEWS) && `views went from ${before.views} to ${now.views}`,
    jumped(before.likes, now.likes, MORE_LIKES) && `likes went from ${before.likes} to ${now.likes}`,
    now.comments > before.comments && `comments went from ${before.comments} to ${now.comments}`,
  ].filter(Boolean);
  return why.length ? why.join(", ") : null;
}

export function toAnalyse(posts: Post[], comments: Comment[], raw: string | null): string[] {
  const known = readAnalysed(raw);
  const newest = (a: Item, b: Item) => b.at.localeCompare(a.at);
  const wrote = posts
    .filter((p) => p.status === "posted")
    .map((p): Item => ({ id: idIn(p.url) || noteId(p.path), platform: p.platform, at: p.date, where: p.path, views: p.views ?? 0, likes: p.likes ?? 0, comments: p.comments ?? 0 }));
  const said = comments
    .filter((c) => replyId(c))
    .map((c): Item => ({ id: replyId(c), platform: c.platform, at: c.at, where: "comment", views: c.views ?? 0, likes: c.likes ?? 0, comments: c.replies ?? 0 }));
  return [...wrote.sort(newest), ...said.sort(newest)].flatMap((item) => {
    const why = whyAgain(known.get(item.id), item);
    return why ? [`- \`${item.id} · ${countsText(item)}\` (${PLATFORM_LABEL[item.platform]}, ${item.where}): ${why}`] : [];
  });
}

function commentsIn(raw: string | null): Comment[] {
  try {
    return readComments(raw);
  } catch {
    return [];
  }
}

export async function readyAnalysis(folders: SignalFolders, platform: Platform): Promise<string[]> {
  const all = await loadPosts((await fetchVaultNotes()).filter((n) => isPostNote(n) && isInside(folders, n.path)));
  const items = await Promise.all(
    postFolders(folders).filter(({ sites }) => sites.includes(platform)).map(async ({ sites }) => {
      const at = (name: "analysis" | "comments" | "lessons") => siteNote(folders, sites[0]!, name);
      const posts = all.filter((p) => sites.includes(p.platform));
      await changeNote(at("lessons"), (raw) => lessonsNote(raw, posts, null, toLocalDateStr())).catch(() => null);
      await changeNote(at("analysis"), (raw) => raw ?? ANALYSIS_NOTE);
      const [comments, analysed] = await Promise.all([at("comments"), at("analysis")].map(async (p) => (await readNoteOrNull(p))?.content ?? null));
      return toAnalyse(posts.filter((p) => p.platform === platform), commentsIn(comments).filter((c) => c.platform === platform), analysed);
    }),
  );
  return items.flat();
}
