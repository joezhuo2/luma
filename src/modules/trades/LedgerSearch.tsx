import { CircleHelp, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ICON_LOOK, IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const HINTS: [string, string][] = [
  ["grade>B  grade<=C  grade:none", "Journal grade, A is best"],
  ["rules:yes  rules:no", "Followed your rules"],
  ["date:11/05/2026-12/09/2026", "Close date, or one day"],
  ["pl:>20%  pl:<-50", "P/L percent or amount"],
  ["held:>30", "Days held"],
  ["tag:  account:  ticker:  setup:", "Tag, account, symbol or setup"],
  ["type:option  status:win", "stock, option, call, put; win, loss, open"],
  ["taken:no  missed:skipped  missed:gut", "Trades not taken (Not taken tab)"],
];

export function LedgerSearch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center gap-1 min-w-[12rem] flex-[2_1_14rem] max-w-md">
      <div className="relative w-full">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          type="search"
          aria-label="Search trades"
          placeholder="Search trades, e.g. grade>B rules:yes"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-8 pl-8 pr-8 [&::-webkit-search-cancel-button]:hidden"
        />
        {value && (
          <IconButton icon={X} label="Clear search" variant="ghost" small className="absolute right-1 top-1/2 -translate-y-1/2" onClick={() => onChange("")} />
        )}
      </div>
      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>
          <Button type="button" size="icon" variant="ghost" aria-label="Search syntax" className={cn("h-8 w-8 shrink-0", ICON_LOOK.ghost)}>
            <CircleHelp aria-hidden />
          </Button>
        </TooltipTrigger>
        <TooltipContent className="max-w-80">
          <p className="mb-1">Words match name, account, notes, tags, grade and dates. Filters:</p>
          <ul className="space-y-0.5">
            {HINTS.map(([code, text]) => (
              <li key={code}>
                <code className="font-mono">{code}</code> <span className="text-muted-foreground">{text}</span>
              </li>
            ))}
          </ul>
        </TooltipContent>
      </Tooltip>
    </div>
  );
}
