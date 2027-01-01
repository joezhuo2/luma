import { useMemo, type ComponentType } from "react";
import type { LucideIcon } from "lucide-react";
import { CardFrame } from "@/components/cards/CardFrame";
import { useCard, type CardProps } from "@/components/cards/card";
import { useColumns } from "@/components/cards/useColumns";
import { ChartFrame, ChartPlot } from "@/components/charts/Chart";
import { resolveStyle, type ChartData, type ChartStyle } from "@/components/charts/data";
import { useWeather, type WeatherData } from "@/hooks/useWeather";
import { useAtmosphere } from "@/lib/weather/atmosphereStore";
import { COLS } from "@/lib/cards/cardLayout";

export type WeatherCardProps = CardProps & { data: WeatherData; squeezed: boolean };

export function weatherCard(Body: ComponentType<WeatherCardProps>, icon: LucideIcon): ComponentType<CardProps> {
  return function WeatherCard(props: CardProps) {
    const { cityId } = useAtmosphere();
    const { data, error } = useWeather(cityId);
    const { onOpen } = useCard();
    const squeezed = useColumns() < COLS;
    const note = !cityId ? "Pick your city in The Atmosphere." : !data && error ? "Weather is unavailable. Luna tries again every 10 minutes." : null;
    return (
      <CardFrame icon={icon} surface={onOpen ? undefined : "glass-card"} loading={!note && !data}>
        {note ? <p className="text-sm text-muted-foreground">{note}</p> : data && <Body {...props} data={data} squeezed={squeezed} />}
      </CardFrame>
    );
  };
}

export const formatHour = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", hour12: true });

interface Point {
  at: string;
  value: number;
}

export function HourChart({ points, style, height, name, color, format, max, numbers }: { points: Point[]; style: ChartStyle; height: number; name: string; color: string; format: (value: number) => string; max?: number; numbers?: boolean }) {
  const data = useMemo<ChartData>(
    () => ({ kind: "time", keys: points.map((p) => formatHour(p.at)), series: [{ id: name, name, color, values: points.map((p) => p.value) }] }),
    [points, name, color],
  );
  const label = `${name}: ${points.map((p) => `${formatHour(p.at)} ${format(p.value)}`).join(", ")}`;
  return (
    <ChartFrame height={height}>
      {(width, animate) => <ChartPlot data={data} style={resolveStyle(data, style)} width={width} height={height} animate={animate} label={label} format={format} max={max} numbers={numbers} />}
    </ChartFrame>
  );
}
