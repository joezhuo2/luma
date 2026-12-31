import { GlideEffect } from "@/components/crystal/GlideEffect";
import { IconButton } from "@/components/ui/icon-button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CHART_STYLES, fittingStyles, type ChartData, type ChartStyle } from "./data";

interface Props {
  data: ChartData;
  value: ChartStyle;
  onChange: (style: ChartStyle) => void;
}

export function StylePicker({ data, value, onChange }: Props) {
  const fits = fittingStyles(data);
  if (fits.length < 2) return null;
  return (
    <GlideEffect
      role="radiogroup"
      aria-label="Chart style"
      className="flex w-fit max-w-full flex-wrap gap-1 [--cd-spring:cubic-bezier(0.2,0.8,0.2,1)] [--cd-glide-bg:hsl(var(--primary))] [--cd-glide-shadow:none] [--cd-glide-radius:0.5rem]"
    >
      {CHART_STYLES.filter((s) => fits.includes(s.id)).map((s) => (
        <IconButton
          key={s.id}
          icon={s.icon}
          label={s.label}
          variant="ghost"
          role="radio"
          aria-checked={s.id === value}
          data-active={s.id === value || undefined}
          onClick={() => onChange(s.id)}
          className={`rounded-lg hover:bg-transparent ${s.id === value ? "text-primary-foreground hover:text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
        />
      ))}
    </GlideEffect>
  );
}

export function StyleButton(props: Props) {
  if (fittingStyles(props.data).length < 2) return null;
  const current = CHART_STYLES.find((s) => s.id === props.value) ?? CHART_STYLES[0];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <IconButton icon={current.icon} label="Chart style" variant="ghost" className="-my-2 shrink-0 text-muted-foreground hover:text-foreground" />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-auto max-w-[calc(100vw-1rem)] p-2"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
      >
        <StylePicker {...props} />
      </PopoverContent>
    </Popover>
  );
}
