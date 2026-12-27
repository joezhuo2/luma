import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Heading, type RowComponent } from "@/modules/taskbar/rows";
import { firstMenu, letterProblem, menuName, moveItem, savedMenu, type MenuItem } from "./menu";

const NEEDS: Record<string, string> = {
  convert: "One or more files, with the Luna taskbar on",
  stash: "Files and folders, with the Luna taskbar on",
  claude: "Files and folders, with the Luna taskbar on",
  space: "One folder, with the Luna taskbar on",
  vault: "Notes, text, pictures and PDFs, while Luna runs",
  observatory: "One PDF, while Luna runs",
  "luna-terminal": "One folder, while Luna runs",
};

export function MenuSettings({ Row, menu, onSave }: { Row: RowComponent; menu: MenuItem[]; onSave: (next: MenuItem[] | null) => void }) {
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const save = (next: MenuItem[] | null) => {
    setProblem(null);
    onSave(next);
  };
  const change = (id: string, to: Partial<MenuItem>) => save(menu.map((i) => (i.id === id ? { ...i, ...to } : i)));
  const type = (id: string, typed: string) => {
    const letter = typed.trim().slice(-1).toUpperCase();
    const text = letterProblem(menu, id, letter);
    if (text) return setProblem({ id, text });
    change(id, { letter });
  };
  const first = JSON.stringify(savedMenu(menu)) === JSON.stringify(savedMenu(firstMenu()));

  return (
    <>
      <Heading>Right-click menu</Heading>
      <Row title="Actions" description="Choose what shows, the order and the key that runs each action while the menu is open. Only actions that fit what you clicked appear.">
        <Button variant="outline" size="sm" disabled={first} onClick={() => save(null)}>
          Reset
        </Button>
      </Row>
      <ul aria-label="Right-click menu actions">
        {menu.map((item, i) => {
          const name = menuName(item.id);
          const bad = problem?.id === item.id ? problem.text : null;
          return (
            <li key={item.id} className="flex items-center gap-2 py-1">
              <div className="min-w-0 flex-1">
                <p className={`truncate text-sm ${item.on ? "" : "text-muted-foreground"}`}>{name}</p>
                {bad ? (
                  <p role="alert" id={`menu-${item.id}-bad`} className="text-xs text-destructive">
                    {bad}
                  </p>
                ) : (
                  NEEDS[item.id] && <p className="text-xs text-muted-foreground">{NEEDS[item.id]}</p>
                )}
              </div>
              <Input
                value={item.letter}
                onChange={(e) => type(item.id, e.target.value)}
                onBlur={() => bad && setProblem(null)}
                aria-label={`Key for ${name}`}
                aria-invalid={bad !== null}
                aria-describedby={bad ? `menu-${item.id}-bad` : undefined}
                autoComplete="off"
                className="h-8 w-10 px-0 text-center text-xs uppercase"
              />
              <IconButton icon={ChevronUp} label={`Move ${name} up`} variant="ghost" disabled={i === 0} onClick={() => save(moveItem(menu, item.id, -1))} />
              <IconButton icon={ChevronDown} label={`Move ${name} down`} variant="ghost" disabled={i === menu.length - 1} onClick={() => save(moveItem(menu, item.id, 1))} />
              <Switch checked={item.on} onCheckedChange={(on) => change(item.id, { on })} aria-label={`Show ${name}`} />
            </li>
          );
        })}
      </ul>
    </>
  );
}
