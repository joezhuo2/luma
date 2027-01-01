import { useEffect } from "react";
import { deliver } from "@/lib/app/notifications";
import { isQuiet, notifySettings } from "@/lib/settings/notifySettings";
import { onVaultChanged } from "@/lib/native/vaultNative";
import { isDesktop } from "@/lib/native/platform";
import { nextCheck, postAlerts, POSTS_CHANGED } from "./queue";
import { queuedPosts } from "./usePosts";
import type { Post } from "./model";

const START_MS = 20_000;
const SETTLE_MS = 1500;

export default function PostReminder() {
  useEffect(() => {
    let posts: Post[] = [];
    let live = true;
    let due = 0;
    let load = 0;

    const check = () => {
      window.clearTimeout(due);
      const now = new Date();
      deliver(postAlerts(posts, now));
      const wait = nextCheck(posts, now, isQuiet(notifySettings.getState(), now));
      if (wait !== null) due = window.setTimeout(check, wait);
    };
    const reload = (delay: number) => {
      window.clearTimeout(load);
      load = window.setTimeout(() => {
        queuedPosts().then(
          (found) => {
            if (!live) return;
            posts = found;
            check();
          },
          () => undefined,
        );
      }, delay);
    };

    reload(START_MS);
    const changed = () => reload(SETTLE_MS);
    window.addEventListener(POSTS_CHANGED, changed);
    const stop = isDesktop()
      ? onVaultChanged(({ paths }) => {
          if (paths.some((p) => /(^|\/)posts\//i.test(p) || posts.some((q) => q.path === p))) changed();
        })
      : undefined;
    return () => {
      live = false;
      window.clearTimeout(due);
      window.clearTimeout(load);
      window.removeEventListener(POSTS_CHANGED, changed);
      stop?.();
    };
  }, []);

  return null;
}
