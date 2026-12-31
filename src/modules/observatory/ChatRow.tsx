import { useState } from "react";
import { Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { ChatHead } from "./askChats";
import { IconButton } from "@/components/ui/icon-button";

export function ChatRow({ head, active, onOpen, onRename, onPin, onDelete }: { head: ChatHead; active: boolean; onOpen: () => void; onRename: (title: string) => void; onPin: () => void; onDelete: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft !== null) {
    const done = (save: boolean) => {
      setDraft(null);
      const title = draft.trim();
      if (save && title && title !== head.title) onRename(title);
    };
    return (
      <li>
        <Input
          autoFocus
          className="h-8 text-xs"
          aria-label={`New name for ${head.title}`}
          value={draft}
          maxLength={120}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => done(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") done(true);
            if (e.key !== "Escape") return;
            e.stopPropagation();
            done(false);
          }}
        />
      </li>
    );
  }
  return (
    <li className={`group rounded-md ${active ? "bg-primary/15" : "hover:bg-secondary/50"}`}>
      <button type="button" aria-current={active || undefined} className="block w-full rounded-md px-2 pt-1.5 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={onOpen}>
        <span className="line-clamp-2 break-words" data-private>{head.title}</span>
      </button>
      <div className="flex items-center gap-0.5 px-1 pb-0.5">
        <span className="mr-auto pl-1 text-[10px] text-muted-foreground">{new Date(head.used).toLocaleDateString()}</span>
        <IconButton variant="ghost" icon={head.pinned ? PinOff : Pin} label={head.pinned ? "Unpin" : "Pin"} aria-label={`${head.pinned ? "Unpin" : "Pin"} ${head.title}`} className={`h-6 w-6 ${head.pinned ? "text-primary" : ""}`} action={() => { onPin(); return false; }} />
        <IconButton variant="ghost" icon={Pencil} label="Rename" aria-label={`Rename ${head.title}`} className="h-6 w-6" action={() => { setDraft(head.title); return false; }} />
        <IconButton variant="ghost" icon={Trash2} label="Delete" aria-label={`Delete ${head.title}`} className="h-6 w-6 hover:text-destructive" action={() => { onDelete(); return false; }} />
      </div>
    </li>
  );
}
