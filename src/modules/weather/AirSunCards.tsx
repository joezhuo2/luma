import { useMemo } from "react";
import { Leaf, Sun, Sunrise, Sunset } from "lucide-react";
import type { WeatherData } from "@/hooks/useWeather";
import { bodyPx } from "@/components/cards/cardRows";
import type { ChartStyle } from "@/components/charts/data";
import { Skeleton } from "@/components/ui/skeleton";
import { useAirQuality } from "@/hooks/useAirQuality";
import { useSeenNow } from "@/hooks/useSeenNow";
import { AQHI_MAX_KM, aqhiRisk, formatAqhi, uvOutlook, uvRisk, type RiskLevel } from "@/lib/weather/airQuality";
import { dayLengthChangeSeconds, daylightState, formatDayLengthChange, formatDuration } from "@/lib/weather/daylight";
import { HourChart, weatherCard, type WeatherCardProps } from "@/modules/weather/weatherCard";
import { BAD, chartColor, GOOD, HIGH, WARN } from "@/lib/settings/palette";

const READING_PX = 176;

const RISK_COLOR: Record<RiskLevel, string> = {
  low: GOOD,
  moderate: WARN,
  high: HIGH,
  "very-high": BAD,
  extreme: chartColor(4),
};

function clock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "--" : d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function hourOnly(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric" });
}

function Reading({ value, unit, label, color, advice }: { value: string; unit: string; label: string; color: string; advice: string }) {
  return (
    <>
      <div className="flex items-baseline gap-3">
        <span className="text-3xl font-bold tracking-tight" style={{ color }}>
          {value}
        </span>
        <span className="text-sm text-muted-foreground">{unit}</span>
        <span
          className="ml-auto rounded-full px-2.5 py-0.5 text-xs font-medium"
          style={{ color, background: `color-mix(in srgb, ${color} 16%, transparent)` }}
        >
          {label}
        </span>
      </div>
      <p className="mt-2 text-sm text-foreground/80">{advice}</p>
    </>
  );
}

function AqhiScale({ value }: { value: number }) {
  const lit = Math.min(10, Math.max(1, Math.round(value)));
  return (
    <div className="mt-3 flex gap-1" aria-hidden>
      {Array.from({ length: 10 }, (_, i) => {
        const color = RISK_COLOR[aqhiRisk(i + 1).level];
        return (
          <span
            key={i}
            className="h-1.5 flex-1 rounded-full"
            style={{ background: i < lit ? color : "hsl(var(--background) / 0.5)" }}
          />
        );
      })}
    </div>
  );
}

function SkeletonLines() {
  return (
    <div className="space-y-3" aria-hidden>
      <Skeleton className="h-9 w-24" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  );
}

const note = (text: string) => <p className="text-sm text-muted-foreground">{text}</p>;

function AirQuality({ w, h, settings, data, squeezed }: WeatherCardProps) {
  const { data: air, isLoading, error } = useAirQuality(data.lat, data.lon);
  const points = useMemo(() => (air?.forecast ?? []).map((p) => ({ at: p.at, value: p.aqhi })), [air]);
  if (data.lat == null || data.lon == null) return note("This location has no map point to find an air quality station from.");
  if (isLoading) return <SkeletonLines />;
  if (error) return note("Air quality could not be loaded. It will try again shortly.");
  if (!air) return note(`No Environment Canada air quality station within ${AQHI_MAX_KM} km of ${data.cityName}.`);
  const { observation: obs, peak } = air;
  const risk = aqhiRisk(obs.aqhi);
  const peakRisk = peak ? aqhiRisk(peak.aqhi) : null;
  const more = w * h > 1 || squeezed;
  return (
    <>
      <Reading value={formatAqhi(obs.aqhi)} unit="AQHI" label={risk.label} color={RISK_COLOR[risk.level]} advice={risk.advice} />
      <AqhiScale value={obs.aqhi} />
      {more && peak && peakRisk && (
        <p className="mt-3 text-xs text-muted-foreground">
          Next 24 h: up to{" "}
          <span className="font-medium" style={{ color: RISK_COLOR[peakRisk.level] }}>
            {formatAqhi(peak.aqhi)}
          </span>{" "}
          ({peakRisk.label.toLowerCase()}) around {hourOnly(peak.at)}
        </p>
      )}
      {more && settings.station !== false && (
        <p className="mt-1 text-[11px] text-muted-foreground">
          {obs.stationName} station · {Math.round(obs.distanceKm)} km away · measured {clock(obs.observedAt)}
        </p>
      )}
      {h > 1 && settings.chart !== false && points.length > 0 && (
        <div className="mt-4">
          <HourChart points={points} style={settings.style as ChartStyle} height={Math.min(320, bodyPx(h) - READING_PX)} name="AQHI" color={RISK_COLOR[risk.level]} format={formatAqhi} />
        </div>
      )}
    </>
  );
}

function Uv({ h, settings, data }: WeatherCardProps) {
  const now = useSeenNow();
  const uv = uvOutlook(data.forecasts, data.hourly, now);
  const points = useMemo(() => data.hourly.slice(0, 24).flatMap((hour) => (hour.uv == null ? [] : [{ at: hour.timestamp, value: hour.uv }])), [data.hourly]);
  if (!uv.day && uv.peak == null) return note("No UV forecast for the next day.");
  const index = uv.day?.index ?? uv.peak!.index;
  const risk = uvRisk(index);
  const when = uv.day ? `${uv.day.name}'s max` : "Max in the next 24 h";
  return (
    <>
      <Reading value={String(Math.round(index))} unit={when} label={risk.label} color={RISK_COLOR[risk.level]} advice={risk.advice} />
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {uv.now != null && (
          <span>
            Now <span className="font-medium text-foreground">{uv.now}</span>
          </span>
        )}
        {uv.peak && (
          <span>
            Highest hour <span className="font-medium text-foreground">{uv.peak.index}</span> at {hourOnly(uv.peak.at)}
          </span>
        )}
      </div>
      {h > 1 && settings.chart !== false && points.length > 1 && (
        <div className="mt-4">
          <HourChart points={points} style={settings.style as ChartStyle} height={Math.min(320, bodyPx(h) - READING_PX)} name="UV index" color={RISK_COLOR[risk.level]} format={(n) => String(Math.round(n))} />
        </div>
      )}
    </>
  );
}

export const AirQualityCard = weatherCard(AirQuality, Leaf);
export const UvCard = weatherCard(Uv, Sun);

export function DaylightBar({ data }: { data: WeatherData }) {
  const now = useSeenNow();
  const state = daylightState(data.sunTimes.sunrise, data.sunTimes.sunset, now);
  if (!state) return null;
  const change = data.lat != null && data.lon != null ? dayLengthChangeSeconds(now, data.lat, data.lon) : null;
  const isDay = state.phase === "day";
  const pct = Math.round(state.progress * 100);

  return (
    <div className="rounded-lg bg-background/20 p-3">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 font-medium">
          {isDay ? <Sunset className="w-3.5 h-3.5 text-orange-400" /> : <Sunrise className="w-3.5 h-3.5 text-amber-400" />}
          {isDay ? `${formatDuration(state.remainingMs)} of daylight left` : `Sunrise in ${formatDuration(state.remainingMs)}`}
        </span>
        {change != null && <span className="text-muted-foreground">{formatDayLengthChange(change)}</span>}
      </div>
      <div
        className="mt-2 h-1.5 rounded-full bg-background/50 overflow-hidden"
        role="progressbar"
        aria-label={isDay ? "Daylight elapsed" : "Night elapsed"}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-full"
          style={{
            width: `${pct}%`,
            background: isDay
              ? "linear-gradient(90deg, hsl(40 95% 60%), hsl(25 95% 58%))"
              : "linear-gradient(90deg, hsl(230 60% 45%), hsl(260 55% 65%))",
          }}
        />
      </div>
    </div>
  );
}
