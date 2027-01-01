import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popup, PopupChevron, PopupOption, TRIGGER_CLASS, usePopup, useScrollToActive } from "@/components/ui/popup";

export interface ComboboxOption {
  value: string;
  label: string;
  /** Secondary text shown after the label and searched with it, e.g. a region. */
  hint?: string;
}

interface ThemedComboboxProps {
  value: string;
  /** Trigger text when the current value is not among `options` (e.g. while they load). */
  valueLabel?: string;
  onChange: (value: string) => void;
  /** Every option that can be searched. */
  options: ComboboxOption[];
  /** Shown before anything is typed; defaults to the first `limit` options. */
  suggestions?: ComboboxOption[];
  /** Most rows rendered at once, so a list of hundreds stays light. */
  limit?: number;
  loading?: boolean;
  className?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  "aria-label"?: string;
  /** Extra content between the search box and the list, e.g. a "use my location" row. Gets a way to close the panel. */
  header?: (close: () => void) => ReactNode;
}

/** Lowercase with accents removed, so "montreal" finds "Montréal". */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

/** Label prefix matches first, then label matches, then hint matches. */
function searchOptions(options: ComboboxOption[], query: string, limit: number): ComboboxOption[] {
  const q = fold(query.trim());
  const starts: ComboboxOption[] = [];
  const contains: ComboboxOption[] = [];
  const hinted: ComboboxOption[] = [];
  for (const option of options) {
    const label = fold(option.label);
    if (label.startsWith(q)) starts.push(option);
    else if (label.includes(q)) contains.push(option);
    else if (option.hint && fold(option.hint).includes(q)) hinted.push(option);
  }
  return [...starts, ...contains, ...hinted].slice(0, limit);
}

export function ThemedCombobox({
  value,
  valueLabel,
  onChange,
  options,
  suggestions,
  limit = 50,
  loading,
  className,
  placeholder = "Select…",
  searchPlaceholder = "Search…",
  emptyText = "No matches",
  "aria-label": ariaLabel,
  header,
}: ThemedComboboxProps) {
  const { open, setOpen, close, pos, triggerRef, panelRef } = usePopup(false);
  const [query, setQuery] = useState("");
  const listId = useId();
  const [active, setActive] = useState(0);

  const selectedLabel = options.find((o) => o.value === value)?.label ?? valueLabel;

  const results = useMemo(
    () =>
      query.trim()
        ? searchOptions(options, query, limit)
        : (suggestions ?? options).slice(0, limit),
    [options, suggestions, query, limit],
  );

  // Revealed for the keyboard only, as in ThemedSelect.
  const reveal = useRef(true);

  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  useEffect(() => {
    reveal.current = true;
    const selected = results.findIndex((o) => o.value === value);
    setActive(selected >= 0 ? selected : 0);
  }, [results, value]);

  const listRef = useScrollToActive(open, active, reveal);

  const pick = (index: number) => {
    const option = results[index];
    if (!option) return;
    onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onTriggerKeyDown = (e: ReactKeyboardEvent) => {
    if (!open && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      setOpen(true);
    }
  };

  const onSearchKeyDown = (e: ReactKeyboardEvent) => {
    reveal.current = true;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(active);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onTriggerKeyDown}
        className={cn(TRIGGER_CLASS, className)}
      >
        <span className={cn("truncate", !selectedLabel && "text-muted-foreground")}>
          {selectedLabel ?? placeholder}
        </span>
        <PopupChevron open={open} />
      </button>

      <Popup open={open} pos={pos} panelRef={panelRef}>
        <div className="w-80 max-w-[calc(100vw-16px)]">
          <div className="flex items-center gap-2 border-b border-border/50 px-3">
            <Search className="h-3.5 w-3.5 shrink-0 opacity-50" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onSearchKeyDown}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              aria-controls={listId}
              className="h-10 w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
          {header?.(close)}
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            className="scrollbar-thin max-h-64 overflow-y-auto p-1"
          >
            {results.map((option, index) => (
              <PopupOption
                key={option.value}
                index={index}
                active={index === active}
                selected={option.value === value}
                onMouseEnter={() => {
                  reveal.current = false;
                  setActive(index);
                }}
                onClick={() => pick(index)}
              >
                <span className="min-w-0 flex-1 truncate">
                  {option.label}
                  {option.hint && (
                    <span className="ml-2 text-xs text-muted-foreground">{option.hint}</span>
                  )}
                </span>
              </PopupOption>
            ))}
            {results.length === 0 && (
              <p className="px-3 py-2 text-sm text-muted-foreground">
                {loading ? "Loading…" : emptyText}
              </p>
            )}
          </div>
        </div>
      </Popup>
    </>
  );
}
