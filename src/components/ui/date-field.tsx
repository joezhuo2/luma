import { Calendar } from "@/components/ui/calendar";
import { cn, toLocalDateStr } from "@/lib/utils";
import { Popup, PopupChevron, TRIGGER_CLASS, usePopup } from "@/components/ui/popup";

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

interface DateFieldProps {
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
  const { open, setOpen, pos, triggerRef, panelRef } = usePopup(false);

  const selected = parseDateStr(value);
  const minDate = min ? parseDateStr(min) : undefined;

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
        <PopupChevron open={open} />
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
