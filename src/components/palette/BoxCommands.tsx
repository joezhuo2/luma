import { appUi } from "@/lib/app/appUi";
import { sendTo, targetsFor } from "@/lib/items/sendTo";
import type { BoxMode } from "@/lib/ai/oneBox";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { ArrowRight, MessageCircleQuestion, NotebookPen, PenLine } from "lucide-react";
import { ITEM, ItemIcon } from "@/components/palette/parts";

export function SendToCommands({ opened, targets, onClose }: { opened: NonNullable<ReturnType<typeof appUi.getState>["opened"]>; targets: ReturnType<typeof targetsFor>; onClose: () => void }) {
  return (
    <CommandGroup heading="Send to">
      {targets.map(({ id, label, icon }) => (
        <CommandItem
          key={id}
          value={`send-to-${id}`}
          onSelect={() => {
            onClose();
            sendTo(id, opened.item, opened.leave);
          }}
          className={ITEM}
        >
          <ItemIcon icon={icon} shrink />
          <p className="flex-1 min-w-0 text-sm font-medium truncate">{label}</p>
          <span data-private className="max-w-[45%] truncate text-xs text-muted-foreground">
            {opened.item.title}
          </span>
        </CommandItem>
      ))}
    </CommandGroup>
  );
}

export function LogOrAskCommands({ text, onOpen }: { text: string; onOpen: (mode: BoxMode) => void }) {
  return (
    <CommandGroup heading="Log or ask">
      {([
        { mode: "log", Icon: PenLine, title: text ? `Log "${text}"` : "Log anything", hint: "Files it as a habit, mood, note or task, with undo" },
        { mode: "ask", Icon: MessageCircleQuestion, title: text ? `Ask "${text}"` : "Ask your life", hint: "Answers from your notes, trades, mail, calendar and code" },
      ] as const).map(({ mode, Icon, title, hint }) => (
        <CommandItem key={mode} value={`one-box-${mode}`} onSelect={() => onOpen(mode)} className={ITEM}>
          <ItemIcon icon={Icon} />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium truncate">{title}</p>
            <p className="text-xs text-muted-foreground truncate">{hint}</p>
          </div>
          <ArrowRight className="w-4 h-4 text-muted-foreground/40" />
        </CommandItem>
      ))}
    </CommandGroup>
  );
}

export function QuickAddNote({ text, onSelect }: { text: string; onSelect: () => void }) {
  return (
    <CommandGroup heading="Vault">
      <CommandItem
        value="quick-add-vault"
        onSelect={onSelect}
        className={ITEM}
      >
        <ItemIcon icon={NotebookPen} />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium truncate">
            {text ? `Quick add "${text}"` : "Quick Add to Vault"}
          </p>
          <p className="text-xs text-muted-foreground">
            Append to Inbox.md in your Obsidian vault
          </p>
        </div>
        <ArrowRight className="w-4 h-4 text-muted-foreground/40" />
      </CommandItem>
    </CommandGroup>
  );
}
