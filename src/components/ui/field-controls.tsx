/**
 * Themed replacements for the native <select>, date and time controls.
 *
 * The browser-native widgets render their popup with OS chrome (a white sheet on
 * Windows/Chrome) which reads as a hole punched through the app's dark glass
 * theme. These are drop-in equivalents that render the popup ourselves, in a
 * portal so a dialog's overflow/stacking context can never clip it.
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, m } from "framer-motion";
import { Check, ChevronDown, Search } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { cn, toLocalDateStr } from "@/lib/utils";
import { parseTimeInput, suggestTimes } from "@/lib/calendar/timeInput";

/* ── shared styling ── */

const TRIGGER_CLASS =
  "flex w-full items-center justify-between gap-2 rounded-lg bg-secondary/50 px-3 py-2.5 text-left text-sm text-foreground outline-none transition-colors hover:bg-secondary/70 focus-visible:ring-1 focus-visible:ring-primary/50 disabled:cursor-not-allowed disabled:opacity-50";

const PANEL_CLASS =
  "overflow-hidden rounded-xl border border-border/60 bg-popover/95 text-popover-foreground shadow-2xl shadow-black/50 ring-1 ring-white/5 backdrop-blur-xl";

const ROW_CLASS =
  "flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors";

const MAX_PANEL_HEIGHT = 288;

/* ── positioning ── */

type Placement = "top" | "bottom";

interface PopupPos {
  top: number;
  left: number;
  width?: number;
  placement: Placement;
}

/**
 * Pin a portalled panel to its trigger using fixed coordinates, flipping above
 * the trigger when the viewport has no room below.
 */
export function usePopupPosition(
  open: boolean,
  triggerRef: RefObject<HTMLElement>,
  panelRef: RefObject<HTMLElement>,
  matchTriggerWidth: boolean,
  /** Re-measures when it changes, for a panel whose content changes size while open. */
  remeasureKey?: unknown,
): PopupPos | null {
  const [pos, setPos] = useState<PopupPos | null>(null);

  const update = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const panelHeight = Math.min(
      panelRef.current?.offsetHeight || MAX_PANEL_HEIGHT,
      MAX_PANEL_HEIGHT,
    );
    const roomBelow = window.innerHeight - rect.bottom - 8;
    const roomAbove = rect.top - 8;
    const placement: Placement =
      roomBelow < panelHeight && roomAbove > roomBelow ? "top" : "bottom";

    const width = matchTriggerWidth ? rect.width : undefined;
    const panelWidth = width ?? panelRef.current?.offsetWidth ?? rect.width;
    const left = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - panelWidth - 8),
    );
    const top =
      placement === "bottom"
        ? rect.bottom + 6
        : Math.max(8, rect.top - 6 - panelHeight);

    setPos({ top, left, width, placement });
  }, [matchTriggerWidth, panelRef, triggerRef]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    update();
    // Re-measure once the panel has actually rendered, so the flip decision and
    // the "above" offset use its real height rather than the max estimate.
    const raf = requestAnimationFrame(update);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open, update, remeasureKey]);

  return pos;
}

/** Close on outside pointer-down or Escape. */
export function useDismiss(
  open: boolean,
  onClose: () => void,
  refs: RefObject<HTMLElement>[],
) {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (refs.some((r) => r.current?.contains(target))) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Swallow it, otherwise the surrounding dialog closes too.
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, onClose, refs]);
}

/** The portalled, animated panel shared by every control below. */
export function Popup({
  open,
  pos,
  panelRef,
  role,
  children,
}: {
  open: boolean;
  pos: PopupPos | null;
  panelRef: RefObject<HTMLDivElement>;
  role?: string;
  children: ReactNode;
}) {
  const offset = pos?.placement === "top" ? 4 : -4;
  return createPortal(
    <AnimatePresence>
      {open && (
        <m.div
          ref={panelRef}
          role={role}
          // Lets a popup that holds other controls tell their portalled panels
          // apart from an outside click (see TaskViewMenu).
          data-popup=""
          initial={{ opacity: 0, scale: 0.97, y: offset }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: offset }}
          transition={{ duration: 0.13, ease: "easeOut" }}
          style={{
            position: "fixed",
            top: pos?.top ?? 0,
            left: pos?.left ?? 0,
            width: pos?.width,
            visibility: pos ? "visible" : "hidden",
            pointerEvents: "auto",
          }}
          className={cn("z-[120]", PANEL_CLASS)}
        >
          {children}
        </m.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/* ── select ── */

export interface SelectOption {
  value: string;
  label: string;
  /** Optional swatch, e.g. a category colour. */
  color?: string;
}

export interface ThemedSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  title?: string;
  "aria-label"?: string;
}

export function ThemedSelect({
  value,
  onChange,
  options,
  className,
  placeholder = "Select…",
  disabled,
  title,
  "aria-label": ariaLabel,
}: ThemedSelectProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const pos = usePopupPosition(open, triggerRef, panelRef, true);
  const close = useCallback(() => setOpen(false), []);
  const dismissRefs = useMemo(() => [triggerRef, panelRef], []);
  useDismiss(open, close, dismissRefs);

  // Keep the highlighted row visible while arrowing through a long list.
  // Not on hover: the row under a still cursor changes as the list scrolls,
  // and revealing it would pull the list back against the wheel.
  const reveal = useRef(true);

  useEffect(() => {
    if (!open) return;
    reveal.current = true;
    setActive(selectedIndex >= 0 ? selectedIndex : 0);
  }, [open, selectedIndex]);

  useEffect(() => {
    if (!open || !reveal.current) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const pick = (index: number) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    reveal.current = true;
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(options.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(options.length - 1);
    } else if (e.key === "Enter" || e.key === " ") {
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
        title={title}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKeyDown}
        className={cn(TRIGGER_CLASS, className)}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selected?.color && (
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ background: selected.color }}
            />
          )}
          <span className={cn("truncate", !selected && "text-muted-foreground")}>
            {selected?.label ?? placeholder}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 opacity-60 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      <Popup open={open} pos={pos} panelRef={panelRef} role="listbox">
        <div ref={listRef} className="scrollbar-thin max-h-72 overflow-y-auto p-1">
          {options.map((option, index) => {
            const isSelected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-index={index}
                onMouseEnter={() => {
                    reveal.current = false;
                    setActive(index);
                  }}
                onClick={() => pick(index)}
                className={cn(
                  ROW_CLASS,
                  "rounded-lg",
                  index === active
                    ? "bg-primary/20 text-foreground"
                    : "text-foreground/80",
                )}
              >
                {option.color && (
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: option.color }}
                  />
                )}
                <span className="flex-1 truncate">{option.label}</span>
                {isSelected && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                )}
              </button>
            );
          })}
          {options.length === 0 && (
            <p className="px-3 py-2 text-sm text-muted-foreground">No options</p>
          )}
        </div>
      </Popup>
    </>
  );
}

/* ── searchable select ── */

export interface ComboboxOption {
  value: string;
  label: string;
  /** Secondary text shown after the label and searched with it, e.g. a region. */
  hint?: string;
}

export interface ThemedComboboxProps {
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
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const listId = useId();
  const [active, setActive] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selectedLabel = options.find((o) => o.value === value)?.label ?? valueLabel;

  const results = useMemo(
    () =>
      query.trim()
        ? searchOptions(options, query, limit)
        : (suggestions ?? options).slice(0, limit),
    [options, suggestions, query, limit],
  );

  const pos = usePopupPosition(open, triggerRef, panelRef, false);
  const close = useCallback(() => setOpen(false), []);
  const dismissRefs = useMemo(() => [triggerRef, panelRef], []);
  useDismiss(open, close, dismissRefs);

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

  useEffect(() => {
    if (!open || !reveal.current) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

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
        <ChevronDown
          className={cn("h-3.5 w-3.5 shrink-0 opacity-60 transition-transform", open && "rotate-180")}
        />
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
            {results.map((option, index) => {
              const isSelected = option.value === value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-index={index}
                  onMouseEnter={() => {
                    reveal.current = false;
                    setActive(index);
                  }}
                  onClick={() => pick(index)}
                  className={cn(
                    ROW_CLASS,
                    "rounded-lg",
                    index === active ? "bg-primary/20 text-foreground" : "text-foreground/80",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {option.label}
                    {option.hint && (
                      <span className="ml-2 text-xs text-muted-foreground">{option.hint}</span>
                    )}
                  </span>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                </button>
              );
            })}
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

/* ── date ── */

/** Parse "YYYY-MM-DD" at local noon, so DST never shifts the day. */
function parseDateStr(value: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

const DATE_LABEL = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

export interface DateFieldProps {
  /** "YYYY-MM-DD", or "" when unset. */
  value: string;
  onChange: (value: string) => void;
  /** Earliest selectable date, as "YYYY-MM-DD". */
  min?: string;
  className?: string;
  placeholder?: string;
  clearable?: boolean;
  disabled?: boolean;
  title?: string;
  "aria-label"?: string;
}

export function DateField({
  value,
  onChange,
  min,
  className,
  placeholder = "Pick a date",
  clearable,
  disabled,
  title,
  "aria-label": ariaLabel,
}: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const selected = parseDateStr(value);
  const minDate = min ? parseDateStr(min) : undefined;

  const pos = usePopupPosition(open, triggerRef, panelRef, false);
  const close = useCallback(() => setOpen(false), []);
  const dismissRefs = useMemo(() => [triggerRef, panelRef], []);
  useDismiss(open, close, dismissRefs);

  const commit = (date: string) => {
    onChange(date);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={cn(TRIGGER_CLASS, className)}
      >
        <span className={cn("truncate", !selected && "text-muted-foreground")}>
          {selected ? DATE_LABEL.format(selected) : placeholder}
        </span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 opacity-60 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      <Popup open={open} pos={pos} panelRef={panelRef} role="dialog">
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected ?? minDate}
          disabled={minDate ? { before: minDate } : undefined}
          onSelect={(date) => date && commit(toLocalDateStr(date))}
          initialFocus
        />
        <div className="flex items-center justify-between gap-2 border-t border-border/50 px-3 py-2">
          <button
            type="button"
            onClick={() => commit(toLocalDateStr())}
            className="rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
          >
            Today
          </button>
          {clearable && (
            <button
              type="button"
              onClick={() => commit("")}
              className="rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Clear
            </button>
          )}
        </div>
      </Popup>
    </>
  );
}

/* ── time ── */

const TIME_LABEL = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});

function formatTime(value: string): string | undefined {
  const match = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return undefined;
  const date = new Date(2000, 0, 1, Number(match[1]), Number(match[2]));
  return Number.isNaN(date.getTime()) ? undefined : TIME_LABEL.format(date);
}

export interface TimeFieldProps {
  /** "HH:mm" (24-hour), or "" when unset. */
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  title?: string;
  "aria-label"?: string;
}

export function TimeField({
  value,
  onChange,
  className,
  placeholder = "Pick a time",
  disabled,
  title,
  "aria-label": ariaLabel,
}: TimeFieldProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const navigated = useRef(false);

  const slots = useMemo(() => {
    const typed = draft === null ? "" : draft;
    const list = suggestTimes(typed, (slot) => formatTime(slot) ?? slot);
    const exact = parseTimeInput(typed, value);
    if (typed && exact && !list.includes(exact)) return [exact, ...list];
    if (!typed && value && !list.includes(value)) return [...list, value].sort();
    return list;
  }, [draft, value]);

  const pos = usePopupPosition(open, wrapRef, panelRef, true, slots.length);
  const dismissRefs = useMemo(() => [wrapRef, panelRef], []);

  const commit = (text: string | null) => {
    setDraft(null);
    if (text === null) return;
    const next = parseTimeInput(text, value);
    if (next && next !== value) onChange(next);
  };
  const close = useCallback(() => {
    setOpen(false);
    setDraft(null);
  }, []);
  useDismiss(open, close, dismissRefs);

  useEffect(() => {
    if (!open) return;
    navigated.current = false;
    setActive(draft ? 0 : Math.max(0, slots.indexOf(value)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draft]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const pick = (slot: string) => {
    onChange(slot);
    setDraft(null);
    setOpen(false);
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      navigated.current = true;
      setActive((i) => Math.max(0, Math.min(slots.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const typed = draft !== null && !navigated.current ? parseTimeInput(draft, value) : null;
      if (typed) pick(typed);
      else if (open && slots[active]) pick(slots[active]);
    } else if (e.key === "Tab") {
      commit(draft);
      setOpen(false);
    }
  };

  return (
    <>
      <div
        ref={wrapRef}
        className={cn(TRIGGER_CLASS, "cursor-text py-0 focus-within:ring-1 focus-within:ring-primary/50", className)}
      >
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-autocomplete="list"
          aria-label={ariaLabel}
          title={title}
          disabled={disabled}
          placeholder={placeholder}
          value={draft ?? (value ? formatTime(value) ?? value : "")}
          onFocus={(e) => {
            e.currentTarget.select();
            setOpen(true);
          }}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setDraft(e.target.value);
            setOpen(true);
          }}
          onBlur={(e) => {
            if (panelRef.current?.contains(e.relatedTarget as Node)) return;
            commit(draft);
          }}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
        <ChevronDown
          className={cn("h-3.5 w-3.5 shrink-0 opacity-60 transition-transform", open && "rotate-180")}
          onMouseDown={(e) => {
            e.preventDefault();
            if (disabled) return;
            if (open) close();
            else {
              inputRef.current?.focus();
              setOpen(true);
            }
          }}
        />
      </div>

      <Popup open={open} pos={pos} panelRef={panelRef} role="listbox">
        <div ref={listRef} className="scrollbar-thin max-h-72 overflow-y-auto p-1">
          {slots.length === 0 && <div className="px-3 py-2 text-sm text-muted-foreground">No matching time</div>}
          {slots.map((slot, index) => (
            <button
              key={slot}
              type="button"
              role="option"
              aria-selected={slot === value}
              data-index={index}
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => pick(slot)}
              className={cn(ROW_CLASS, "rounded-lg", index === active ? "bg-primary/20 text-foreground" : "text-foreground/80")}
            >
              <span className="flex-1 truncate">{formatTime(slot) ?? slot}</span>
              {slot === value && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
            </button>
          ))}
        </div>
      </Popup>
    </>
  );
}
