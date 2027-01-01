import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Popup, PopupChevron, PopupOption, TRIGGER_CLASS, usePopup, useScrollToActive } from "@/components/ui/popup";

interface SelectOption {
  value: string;
  label: string;
  /** Optional swatch, e.g. a category colour. */
  color?: string;
}

interface ThemedSelectProps {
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
  const { open, setOpen, pos, triggerRef, panelRef } = usePopup(true);
  const [active, setActive] = useState(0);

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const reveal = useRef(true);

  useEffect(() => {
    if (!open) return;
    reveal.current = true;
    setActive(selectedIndex >= 0 ? selectedIndex : 0);
  }, [open, selectedIndex]);

  const listRef = useScrollToActive(open, active, reveal);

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
        <PopupChevron open={open} />
      </button>

      <Popup open={open} pos={pos} panelRef={panelRef} role="listbox">
        <div ref={listRef} className="scrollbar-thin max-h-72 overflow-y-auto p-1">
          {options.map((option, index) => (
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
              {option.color && (
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ background: option.color }}
                />
              )}
              <span className="flex-1 truncate">{option.label}</span>
            </PopupOption>
          ))}
          {options.length === 0 && (
            <p className="px-3 py-2 text-sm text-muted-foreground">No options</p>
          )}
        </div>
      </Popup>
    </>
  );
}
