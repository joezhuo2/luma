import { fetchVaultNotes } from "@/hooks/useVault";
import { changeNote, type NoteChange } from "@/lib/noteFiles";
import { createNote } from "@/modules/jobs/noteBody";
import { editPost, PLATFORM_LABEL, PLATFORMS, postNote, postSlug, type Platform } from "./model";
import { planSync, type SeenPost } from "./syncPlan";
import { isPostNote, loadPosts } from "./usePosts";

interface ReadPage {
  state: "done" | "signed-out" | "changed";
  posts: SeenPost[];
}

export interface SyncResult {
  changes: NoteChange[];
  added: number;
  updated: number;
  signedOut: Platform[];
  problems: string[];
}

async function readPage(platform: Platform): Promise<ReadPage> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<ReadPage>("posts_read", { platform });
}

/** Reads the user's own posts on both sites and brings the post notes up to date. */
export async function syncPosts(folder: string): Promise<SyncResult> {
  const result: SyncResult = { changes: [], added: 0, updated: 0, signedOut: [], problems: [] };
  const pages = await Promise.allSettled(PLATFORMS.map(readPage));
  const notes = await fetchVaultNotes();
  const paths = notes.map((n) => n.path);
  const posts = await loadPosts(notes.filter(isPostNote));
  for (const [i, platform] of PLATFORMS.entries()) {
    const name = PLATFORM_LABEL[platform];
    const page = pages[i];
    if (page.status === "rejected") {
      result.problems.push(`${name}: ${page.reason instanceof Error ? page.reason.message : String(page.reason)}`);
      continue;
    }
    if (page.value.state === "signed-out") {
      result.signedOut.push(platform);
      continue;
    }
    if (page.value.state !== "done" || !page.value.posts.length) {
      result.problems.push(`${name}: Luma found no posts of yours on the page.`);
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
        const path = await createNote(folder, postSlug(fields, text, fields.posted_at.slice(0, 10)), after, paths);
        paths.push(path);
        result.changes.push({ path, before: null, after });
        result.added++;
      } catch {
        failed++;
      }
    }
    if (failed) result.problems.push(`${name}: ${failed} ${failed === 1 ? "post" : "posts"} could not be saved to your vault.`);
  }
  return result;
}
