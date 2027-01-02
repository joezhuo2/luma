import type { SignalFolders } from "./folders";
import { useIsMutating, useMutation } from "@tanstack/react-query";
import { toast } from "@/lib/app/toast";
import type { useNoteActions } from "@/modules/jobs/useNoteActions";
import { signalChats } from "./chatStore";
import { PLATFORMS } from "./model";
import { reelSettings } from "./reels/settings";
import { syncReels, type ReelSync } from "./reels/sync";
import { syncPosts, type SyncResult } from "./syncPosts";
import { POST_STEPS, syncProgress } from "./syncProgress";
import { plural } from "@/lib/values";

const SYNCING = ["posts", "sync"];

interface SyncOptions {
  folders: SignalFolders;
  notes: Pick<ReturnType<typeof useNoteActions>, "run" | "undoable">;
  onPosts: () => void;
  onReels: (changed: boolean) => void;
}

/** Brings in posts, comments, replies and reels. `onPosts` and `onReels` hear about new ones, so the lessons can be renewed. */
export function useSync({ folders, notes: { run, undoable }, onPosts, onReels }: SyncOptions) {
  const syncing = useIsMutating({ mutationKey: SYNCING }) > 0;
  const sync = useMutation({
    mutationKey: SYNCING,
    mutationFn: (what: "all" | "posts" | "reels") =>
      run("Could not sync", async (): Promise<{ posts: SyncResult | null; reels: ReelSync | null }> => {
        const { name, dir } = reelSettings.get();
        const [doPosts, doReels] = [what !== "reels", what !== "posts" && (what === "reels" || !!name || !!dir)];
        syncProgress.start((doPosts ? POST_STEPS : 0) + (doReels && name ? 1 : 0));
        const [posts, reels] = await Promise.all([doPosts ? syncPosts(folders) : null, doReels ? syncReels(folders) : null]);
        return { posts, reels };
      }),
    onSuccess: (done) => {
      if (!done) return;
      const { posts, reels } = done;
      const [changes, problems] = [[...(posts?.changes ?? []), ...(reels?.changes ?? [])], [...(posts?.problems ?? []), ...(reels?.problems ?? [])]];
      const { added = 0, updated = 0, comments = 0, replies = 0, signedOut = [] } = posts ?? {};
      if (reels) onReels(!!(reels.added || reels.updated) && signalChats.instagram.running() !== "run");
      if (problems.length) toast.error("Not everything was synced", { description: problems.join(" ") });
      if (changes.length) {
        undoable(changes, "Synced", [added && `${plural(added, "post")} added`, updated && `${plural(updated, "post")} updated`, comments && `${plural(comments, "comment")} added`, replies && `${replies} ${replies === 1 ? "reply" : "replies"} to answer`, reels?.added && `${reels.added} new ${reels.added === 1 ? "reel" : "reels"}`, reels?.updated && `${plural(reels.updated, "reel")} updated`, reels?.comments && `${reels.comments} new on your reels`].filter(Boolean).join(", "));
        if ((added || updated) && PLATFORMS.every((p) => signalChats[p].running() !== "run")) onPosts();
      } else if (!problems.length && !signedOut.length) toast.success(posts ? "Your posts and comments are up to date" : "Your reels are up to date");
    },
  });
  return { sync, syncing };
}
