import { type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { parseTimeInput, suggestTimes } from "@/lib/calendar/timeInput";
import { Popup, PopupChevron, PopupOption, TRIGGER_CLASS, useDismiss, usePopupPosition, useScrollToActive } from "@/components/ui/popup";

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

interface TimeFieldProps {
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

  const listRef = useScrollToActive(open, active);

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
        <PopupChevron
          open={open}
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
            <PopupOption
              key={slot}
              index={index}
              active={index === active}
              selected={slot === value}
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => pick(slot)}
            >
              <span className="flex-1 truncate">{formatTime(slot) ?? slot}</span>
            </PopupOption>
          ))}
        </div>
      </Popup>
    </>
  );
}
