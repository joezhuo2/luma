import type { PlannedAlert } from "@/lib/app/notifications";
import { localNow } from "@/modules/jobs/noteBody";
import { firstLine, PLATFORM_LABEL, type Post } from "./model";

export const POSTS_CHANGED = "luna-posts-changed";

type Queued = Pick<Post, "path" | "status" | "scheduled" | "platform" | "text">;

const LATE_MS = 24 * 60 * 60 * 1000;
const QUIET_RETRY_MS = 15 * 60 * 1000;
const MAX_TIMEOUT = 2 ** 31 - 1;

export const duePosts = (posts: Queued[], now: Date): Queued[] => {
  const oldest = localNow(new Date(now.getTime() - LATE_MS));
  const nowText = localNow(now);
  return posts.filter((p) => p.status === "queued" && p.scheduled && p.scheduled <= nowText && p.scheduled >= oldest);
};

export const postAlerts = (posts: Queued[], now: Date): PlannedAlert[] =>
  duePosts(posts, now).map((p) => ({ key: `post:${p.path}:${p.scheduled}`, title: `Time to post on ${PLATFORM_LABEL[p.platform]}`, body: firstLine(p.text, 120) || "Open The Signal to send it" }));

export function nextCheck(posts: Queued[], now: Date, quiet: boolean): number | null {
  const waits = posts.filter((p) => p.status === "queued" && p.scheduled > localNow(now)).map((p) => new Date(p.scheduled).getTime() - now.getTime());
  if (quiet && duePosts(posts, now).length) waits.push(QUIET_RETRY_MS);
  return waits.length ? Math.min(MAX_TIMEOUT, Math.max(1000, Math.min(...waits))) : null;
}
