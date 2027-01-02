import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/app/toast";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { Input } from "@/components/ui/input";
import { LazyList } from "@/components/ui/lazy-list";
import { undoToast } from "@/lib/app/undo";
import { deleteChat, isOnSite, listChats, loadChat, type AskChat, type ChatHead } from "./askChats";
import { ChatRow } from "./ChatRow";
import { errorText } from "./errorText";

export interface ChatStore {
  cached: (id: string) => AskChat | undefined;
  show: (chat: AskChat) => void;
  patch: (folder: string, chat: AskChat, fields: Partial<AskChat>, onSaved: () => void) => unknown;
  forget: (id: string) => void;
}

export const chatsKey = (scope: string, folder: string) => ["ask-chats", scope, folder];

export function PastChats({ folder, scope, site, store, shown, onClose }: { folder: string; scope: string; site?: AskChat["site"]; store: ChatStore; shown: string; onClose: () => void }) {
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const { data: heads, isLoading, error } = useQuery({ queryKey: chatsKey(scope, folder), queryFn: () => listChats(folder, scope) });
  const relist = () => client.invalidateQueries({ queryKey: chatsKey(scope, folder) });
  const read = async (head: ChatHead): Promise<AskChat> => {
    const found = store.cached(head.id) ?? (await loadChat(folder, scope, head));
    if (!found) throw new Error("The saved chat could not be read");
    return found;
  };
  const tryTo = (failed: string, work: () => Promise<unknown>) => void work().catch((err: unknown) => toast.error(failed, { description: errorText(err) }));
  const change = (head: ChatHead, fields: Partial<AskChat>) => tryTo("Could not update the chat", async () => store.patch(folder, await read(head), fields, () => void relist()));
  const remove = (head: ChatHead) =>
    tryTo("Could not delete the chat", async () => {
      const undo = await deleteChat(head);
      store.forget(head.id);
      await relist();
      undoToast(`Deleted ${head.title}`, () => tryTo("Could not restore the chat", () => undo().then(relist)));
    });
  const query = search.trim().toLowerCase();
  const found = (heads ?? []).filter((h) => (!site || isOnSite(h, site)) && (!query || h.title.toLowerCase().includes(query) || h.text.includes(query)));
  return (
    <div className="space-y-2 rounded-lg border border-border/50 bg-background/20 p-3">
      <Input autoFocus className="h-8 text-xs" aria-label="Search chats" placeholder="Search chats" value={search} onChange={(e) => setSearch(e.target.value)} />
      {isLoading ? (
        <SkeletonLines count={3} />
      ) : error ? (
        <p role="alert" className="text-xs text-destructive">Your chats could not be read. {errorText(error)}</p>
      ) : found.length ? (
        <LazyList
          key={query}
          className="max-h-60 space-y-1"
          rows={found.map((h) => (
            <ChatRow
              key={h.id}
              head={h}
              active={h.id === shown}
              onOpen={() =>
                tryTo("Could not open the chat", async () => {
                  store.show(await read(h));
                  onClose();
                })
              }
              onRename={(title) => change(h, { title })}
              onPin={() => change(h, { pinned: !h.pinned })}
              onDelete={() => remove(h)}
            />
          ))}
        />
      ) : (
        <p className="text-xs text-muted-foreground">{query ? "No chat has that in it." : "No saved chats yet."}</p>
      )}
    </div>
  );
}
