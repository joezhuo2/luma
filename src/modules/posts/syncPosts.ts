import { isInside, postFolders, type SignalFolders } from "./folders";
import { fetchVaultNotes } from "@/hooks/useVault";
import { changeNote, readNoteOrNull, type NoteChange } from "@/lib/obsidian/noteFiles";
import { createNote } from "@/modules/jobs/noteBody";
import { commentFrom, commentsNote, commentsPath, mergeComments, readComments } from "./comments";
import { editPost, PLATFORM_LABEL, PLATFORMS, postNote, postSlug, type Platform } from "./model";
import { planSync } from "./syncPlan";
import { mergeReplies, readReplies, repliesNote, repliesPath, replyFrom, type Reply, type SeenReply } from "./replies";
import { syncProgress, type SyncPart } from "./syncProgress";
import { isPostNote, loadPosts } from "./usePosts";
import { errorText, plural } from "@/lib/values";

interface ReadPage {
  state: "done" | "signed-out" | "changed";
  posts: SeenReply[];
}

export interface SyncResult {
  changes: NoteChange[];
  added: number;
  updated: number;
  comments: number;
  replies: number;
  signedOut: Platform[];
  problems: string[];
}

async function readAll() {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const read = async (platform: Platform, what: SyncPart) => {
    let found = 0;
    try {
      const value = await invoke<ReadPage>("posts_read", { platform, what });
      found = value.posts.length;
      return { value, error: null };
    } catch (err) {
      return { value: null, error: errorText(err) };
    } finally {
      syncProgress.finish(platform, what, found);
    }
  };
  const stop = await listen<{ platform: Platform; what: SyncPart; found: number }>("posts-progress", ({ payload }) => syncProgress.found(payload.platform, payload.what, payload.found));
  try {
    return await Promise.all(
      PLATFORMS.map(async (platform) => {
        const posts = await read(platform, "posts");
        if (posts.value?.state !== "signed-out") return { posts, comments: await read(platform, "comments"), replies: await read(platform, "replies") };
        syncProgress.finish(platform, "comments", 0);
        syncProgress.finish(platform, "replies", 0);
        return { posts, comments: null, replies: null };
      }),
    );
  } finally {
    stop();
  }
}

let going: Promise<SyncResult> | null = null;

/** Reads the user's own posts and comments on both sites and brings their notes up to date. */
export const syncPosts = (folders: SignalFolders): Promise<SyncResult> =>
  (going ??= sync(folders).finally(() => {
    going = null;
  }));

async function sync(folders: SignalFolders): Promise<SyncResult> {
  const result: SyncResult = { changes: [], added: 0, updated: 0, comments: 0, replies: 0, signedOut: [], problems: [] };
  const pages = await readAll();
  const seen = [];
  const wrote: Reply[] = [];
  const answered = new Set<string>();
  const notes = await fetchVaultNotes();
  const paths = notes.map((n) => n.path);
  const posts = await loadPosts(notes.filter((n) => isPostNote(n) && isInside(folders, n.path)));
  for (const [i, platform] of PLATFORMS.entries()) {
    const name = PLATFORM_LABEL[platform];
    const { posts: page, comments, replies } = pages[i];
    if (page.value?.state === "signed-out") {
      result.signedOut.push(platform);
      continue;
    }
    if (comments?.value?.state === "done") {
      seen.push(...comments.value.posts.map((c) => commentFrom(platform, c)));
      for (const { parent } of comments.value.posts) if (parent?.startsWith("status:")) answered.add(parent.slice(7));
    }
    else result.problems.push(comments?.error ? `${name} comments: ${comments.error}` : `${name}: Luna could not open your comments.`);
    if (replies?.value?.state === "done") wrote.push(...replies.value.posts.map((r) => replyFrom(platform, r)));
    else result.problems.push(replies?.error ? `${name} replies: ${replies.error}` : `${name}: Luna could not open the replies to you.`);
    if (!page.value) {
      result.problems.push(`${name}: ${page.error}`);
      continue;
    }
    if (page.value.state !== "done" || !page.value.posts.length) {
      result.problems.push(`${name}: Luna found no posts of yours on the page.`);
      continue;
    }
    const { edits, adds } = planSync(posts, platform, page.value.posts, new Date());
    let failed = 0;
    for (const { path, fields } of edits) {
      try {
        result.changes.push(await changeNote(path, (raw) => editPost(raw, fields)));
        result.updated++;
      } catch {
        failed++;
      }
    }
    for (const { fields, text } of adds) {
      try {
        const after = postNote(fields, text);
        const path = await createNote(folders[platform], postSlug(fields, text, fields.posted_at.slice(0, 10)), after, paths);
        paths.push(path);
        result.changes.push({ path, before: null, after });
        result.added++;
      } catch {
        failed++;
      }
    }
    if (failed) result.problems.push(`${name}: ${plural(failed, "post")} could not be saved to your vault.`);
  }
  for (const { sites } of postFolders(folders)) {
    const mine = seen.filter((c) => sites.includes(c.platform));
    if (mine.length) {
      const path = commentsPath(folders, sites[0]!);
      try {
        const { added, updated } = mergeComments(readComments((await readNoteOrNull(path))?.content ?? null), mine);
        if (added || updated) result.changes.push(await changeNote(path, (raw) => commentsNote(raw, mergeComments(readComments(raw), mine).list)));
        result.comments += added;
      } catch (err) {
        result.problems.push(`Your comments could not be saved to your vault. ${errorText(err)}`);
      }
    }
    const theirs = wrote.filter((r) => sites.includes(r.platform));
    if (theirs.length || answered.size) {
      const path = repliesPath(folders, sites[0]!);
      const now = new Date();
      try {
        const { added, changed } = mergeReplies(readReplies((await readNoteOrNull(path))?.content ?? null), theirs, answered, now);
        if (changed) result.changes.push(await changeNote(path, (raw) => repliesNote(raw, mergeReplies(readReplies(raw), theirs, answered, now).list, now)));
        result.replies += added;
      } catch (err) {
        result.problems.push(`The replies to you could not be saved to your vault. ${errorText(err)}`);
      }
    }
  }
  return result;
}
