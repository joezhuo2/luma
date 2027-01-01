import { useRef, type MouseEvent, type ReactNode } from "react";
import { Loader2, MoreHorizontal, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { headerActions, useHiddenHeaderActions } from "@/lib/settings/headerActions";

export interface HeaderAction {
  id: string;
  icon: LucideIcon;
  label: string;
  onSelect: (anchor: HTMLElement) => void;
  hint?: string;
  primary?: boolean;
  danger?: boolean;
  disabled?: boolean;
  busy?: boolean;
}

function ActionButton({ section, action, tipColors }: { section: string; action: HeaderAction; tipColors?: [string, string] }) {
  const shared = { "data-header-action": `${section}.${action.id}`, disabled: action.disabled, onClick: (e: MouseEvent<HTMLButtonElement>) => action.onSelect(e.currentTarget) };
  if (!action.primary) return <IconButton {...shared} icon={action.icon} label={action.label} hint={action.hint} side="bottom" colors={tipColors} danger={action.danger} spinning={action.busy} />;
  return (
    <Button type="button" size="sm" {...shared} disabled={action.disabled || action.busy}>
      {action.busy ? <Loader2 className="motion-safe:animate-spin" aria-hidden="true" /> : <action.icon aria-hidden="true" />}
      {action.label}
    </Button>
  );
}

interface Props {
  section: string;
  actions: HeaderAction[];
  tipColors?: [string, string];
  primaryFirst?: boolean;
  children?: ReactNode;
}

export function HeaderActions({ section, actions, tipColors, primaryFirst, children }: Props) {
  const hidden = useHiddenHeaderActions(section);
  const more = useRef<HTMLButtonElement>(null);
  const picked = useRef(false);
  const tucked = actions.filter((a) => hidden.includes(a.id));

  const shown = actions.filter((a) => !hidden.includes(a.id));
  const button = (action: HeaderAction) => <ActionButton key={action.id} section={section} action={action} tipColors={tipColors} />;

  return (
    <>
      {primaryFirst && shown.filter((a) => a.primary).map(button)}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {children}
        {shown.filter((a) => !primaryFirst || !a.primary).map(button)}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <IconButton ref={more} data-header-more={section} icon={MoreHorizontal} label="More actions" side="bottom" colors={tipColors} />
          </DropdownMenuTrigger>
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
    </>
  );
}
