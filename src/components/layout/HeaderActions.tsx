import { useRef, type ReactNode } from "react";
import { Loader2, MoreHorizontal, type LucideIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { headerActions, useHiddenHeaderActions } from "@/lib/headerActions";
import { cn } from "@/lib/utils";

export interface HeaderAction {
  id: string;
  icon: LucideIcon;
  label: string;
  onSelect: (anchor: HTMLElement) => void;
  hint?: string;
  badge?: ReactNode;
  primary?: boolean;
  danger?: boolean;
  active?: boolean;
  expanded?: boolean;
  disabled?: boolean;
  busy?: boolean;
}

const BUTTON =
  "glass-card-hover inline-flex items-center gap-1 rounded-lg py-1.5 text-xs font-medium transition-colors active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50";

function ActionButton({ section, action, tipColors }: { section: string; action: HeaderAction; tipColors?: [string, string] }) {
  const Icon = action.busy ? Loader2 : action.icon;
  const button = (
    <button
      type="button"
      data-header-action={`${section}.${action.id}`}
      onClick={(e) => action.onSelect(e.currentTarget)}
      disabled={action.disabled || action.busy}
      aria-label={action.primary ? undefined : action.label}
      aria-expanded={action.expanded}
      aria-haspopup={action.expanded === undefined ? undefined : "dialog"}
      className={cn(
        BUTTON,
        action.primary ? "px-3" : "px-2.5",
        action.primary
          ? "text-primary hover:bg-primary hover:bg-none hover:text-primary-foreground"
          : cn(action.active ? "text-foreground" : "text-muted-foreground", action.danger ? "hover:text-destructive" : "hover:text-foreground"),
      )}
    >
      <Icon className={cn("h-3.5 w-3.5", action.busy && "animate-spin")} aria-hidden="true" />
      {action.primary && action.label}
      {action.badge}
    </button>
  );
  if (action.primary) return button;
  return (
    <GlassTip label={action.label} hint={action.hint} side="bottom" colors={tipColors}>
      {button}
    </GlassTip>
  );
}

export function HeaderActions({ section, actions, tipColors }: { section: string; actions: HeaderAction[]; tipColors?: [string, string] }) {
  const hidden = useHiddenHeaderActions(section);
  const more = useRef<HTMLButtonElement>(null);
  const picked = useRef(false);
  const tucked = actions.filter((a) => hidden.includes(a.id));

  return (
    <div className="flex flex-wrap items-center gap-2">
      {actions.filter((a) => !hidden.includes(a.id)).map((action) => (
        <ActionButton key={action.id} section={section} action={action} tipColors={tipColors} />
      ))}
      <DropdownMenu modal={false}>
        <GlassTip label="More" side="bottom" colors={tipColors}>
          <DropdownMenuTrigger asChild>
            <button
              ref={more}
              type="button"
              data-header-more={section}
              aria-label="More actions"
              className={cn(BUTTON, "px-2.5 text-muted-foreground hover:text-foreground data-[state=open]:text-foreground")}
            >
              <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
        </GlassTip>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(e) => {
            if (picked.current) e.preventDefault();
            picked.current = false;
          }}
        >
          {tucked.map((action) => (
            <DropdownMenuItem
              key={action.id}
              disabled={action.disabled || action.busy}
              onSelect={() => {
                picked.current = true;
                action.onSelect(more.current!);
              }}
              className="gap-2"
            >
              <action.icon className="h-4 w-4" aria-hidden="true" />
              {action.label}
              {action.badge}
            </DropdownMenuItem>
          ))}
          {tucked.length > 0 && <DropdownMenuSeparator />}
          <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Show in the header</DropdownMenuLabel>
          {actions.map((action) => (
            <DropdownMenuCheckboxItem
              key={action.id}
              checked={!hidden.includes(action.id)}
              onCheckedChange={(shown) => headerActions.setShown(section, action.id, shown)}
              onSelect={(e) => e.preventDefault()}
            >
              {action.label}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
