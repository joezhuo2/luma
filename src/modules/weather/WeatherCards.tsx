import { useMemo, type ElementType, type ReactNode } from "react";
import {
  AlertTriangle,
  CalendarDays,
  Clock,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudHail,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Droplets,
  Eye,
  Gauge,
  Moon,
  MoonStar,
  Sun,
  Sunrise,
  Sunset,
  Thermometer,
  Umbrella,
  Wind,
} from "lucide-react";
import { bodyPx } from "@/components/cards/cardRows";
import type { ChartStyle } from "@/components/charts/data";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { degrees, getMoonPhase, precipitationNext, type DayForecast, type HourlyForecast } from "@/hooks/useWeather";
import { cn } from "@/lib/utils";
import { DaylightBar } from "@/modules/weather/AirSunCards";
import { formatHour, HourChart, weatherCard, type WeatherCardProps } from "@/modules/weather/weatherCard";
import { INFO } from "@/lib/settings/palette";

const RAIN = INFO;
const LINE = 28;
const HOUR_TILE_PX = 150;
const DAY_PX = 40;

function WeatherIcon({ code, className = "w-6 h-6" }: { code: number; className?: string }) {
  const props = { className };
  if (code === 0 || code === 1) return <Sun {...props} />;
  if (code === 2) return <CloudSun {...props} />;
  if (code >= 3 && code <= 4) return <Cloud {...props} />;
  if (code === 5 || code === 27) return <CloudDrizzle {...props} />;
  if (code === 6 || code === 11 || code === 12 || code === 36) return <CloudRain {...props} />;
  if (code === 7 || code === 8 || code === 28 || code === 37) return <CloudSnow {...props} />;
  if (code === 9 || code === 18 || code === 19 || code === 39) return <CloudLightning {...props} />;
  if (code === 10 || code === 33 || code === 34) return <Cloud {...props} />;
  if (code >= 13 && code <= 17) return <CloudSnow {...props} />;
  if (code === 22 || code === 23) return <CloudFog {...props} />;
  if (code === 24 || code === 25 || code === 26) return <CloudHail {...props} />;
  if (code === 30 || code === 31) return <MoonStar {...props} />;
  if (code === 32) return <Moon {...props} />;
  if (code === 38) return <CloudSnow {...props} />;
  return <Cloud {...props} />;
}

const formatTime = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "--" : date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
};

function StatChip({ icon: Icon, tone = "text-muted-foreground", label, value }: { icon: ElementType | string; tone?: string; label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-lg bg-background/30 p-2">
      {typeof Icon === "string" ? <span className="text-lg leading-none">{Icon}</span> : <Icon className={cn("h-4 w-4 shrink-0", tone)} />}
      <div className="min-w-0">
        <p className="truncate text-[11px] uppercase tracking-wider text-muted-foreground">{label}</p>
        <p className="truncate text-sm font-medium">{value}</p>
      </div>
    </div>
  );
}

function BigTile({ icon: Icon, tone, label, value }: { icon: ElementType | string; tone?: string; label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-2 rounded-lg bg-background/20 p-3 text-center">
      {typeof Icon === "string" ? <span className="text-2xl leading-none">{Icon}</span> : <Icon className={cn("h-6 w-6", tone)} />}
      <span className="text-sm font-medium">{value}</span>
      <span className="text-[11px] text-muted-foreground">{label}</span>
    </div>
  );
}

function Current({ w, h, settings, data, squeezed }: WeatherCardProps) {
  const { current, sunTimes, regionalNormals, warnings } = data;
  const moon = getMoonPhase();
  const stats = (w * h > 1 || squeezed) && settings.stats !== false;
  const chips: ReactNode[] = [
    <StatChip key="wind" icon={Wind} label="Wind" value={`${current.windSpeed} km/h ${current.windDirection}`} />,
    <StatChip key="gusts" icon={Wind} label="Gusts" value={current.windGust ? `${current.windGust} km/h` : "--"} />,
    <StatChip key="humidity" icon={Droplets} label="Humidity" value={current.humidity === null ? "--" : `${current.humidity}%`} />,
    <StatChip key="pressure" icon={Gauge} label="Pressure" value={current.pressure === null ? "--" : `${current.pressure} kPa`} />,
    <StatChip key="dewpoint" icon={Thermometer} label="Dewpoint" value={current.dewpoint === null ? "--" : `${current.dewpoint}°C`} />,
    <StatChip key="sunrise" icon={Sunrise} label="Sunrise" value={formatTime(sunTimes.sunrise)} />,
    <StatChip key="sunset" icon={Sunset} label="Sunset" value={formatTime(sunTimes.sunset)} />,
    <StatChip key="moon" icon={moon.emoji} label="Moon" value={moon.phase} />,
  ];
  const beside = h === 1 && w > 1;
  return (
    <div className={beside && stats ? `grid ${squeezed ? "items-start" : "items-center"} gap-6 ${w === 3 ? "grid-cols-3" : "grid-cols-2"}` : "space-y-4"}>
      <div className="min-w-0 space-y-2">
        {warnings.map((warning, i) => (
          <p key={i} className="flex items-start gap-2 text-sm text-yellow-500">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {(warning.event as Record<string, string>)?.en ?? "Weather Warning"}
          </p>
        ))}
        <div className="flex items-start gap-4">
          <div className="rounded-xl bg-primary/10 p-3">
            <WeatherIcon code={current.iconCode} className="h-10 w-10 text-primary" />
          </div>
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <span className="text-5xl font-bold tracking-tight">{degrees(current.temperature)}</span>
              <span className="text-lg text-muted-foreground">C</span>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{current.condition}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Feels like {degrees(current.windChill ?? current.temperature)}
              {settings.normals !== false && ` · Normal: H ${degrees(regionalNormals.high)} / L ${degrees(regionalNormals.low)}`}
            </p>
          </div>
        </div>
      </div>
      {stats && (
        <div className={`grid gap-3 ${w === 3 ? "col-span-2 grid-cols-4" : w === 2 && h > 1 ? "grid-cols-4" : "grid-cols-2"}`}>{w === 2 && h === 1 && !squeezed ? chips.slice(0, 4) : chips}</div>
      )}
    </div>
  );
}

function HourDetail({ hour }: { hour: HourlyForecast }) {
  const rows: string[] = [hour.temperature === null ? "No temperature" : `${Math.round(hour.temperature)}°C`];
  if (hour.windChill !== null && hour.windChill !== hour.temperature) rows.push(`Feels like ${Math.round(hour.windChill)}°`);
  rows.push(hour.lop > 0 ? `${hour.lop}% chance of precipitation` : "No precipitation expected");
  rows.push(`Wind ${hour.windDirection ? `${hour.windDirection} ` : ""}${hour.windSpeed} km/h`);
  if (hour.uv != null) rows.push(`UV ${hour.uv}`);
  return (
    <span className="flex flex-col gap-0.5 text-xs text-muted-foreground">
      {rows.map((row) => (
        <span key={row}>{row}</span>
      ))}
    </span>
  );
}

const HOUR_COLS: Record<number, string> = { 1: "grid-cols-4", 2: "grid-cols-8", 3: "grid-cols-12" };

function Hourly({ w, h, settings, data, squeezed }: WeatherCardProps) {
  const rows = Math.max(1, Math.floor((bodyPx(h) + 8) / HOUR_TILE_PX));
  const hours = data.hourly.slice(0, Math.min(Number(settings.hours ?? 24), squeezed ? Infinity : w * 4 * rows));
  if (!hours.length) return <p className="text-sm text-muted-foreground">No hourly forecast right now.</p>;
  return (
    <div className={`grid gap-2 ${HOUR_COLS[w]}`}>
      {hours.map((hour) => (
        <GlassTip key={hour.timestamp} label={`${formatHour(hour.timestamp)} · ${hour.condition || "No condition"}`} detail={<HourDetail hour={hour} />}>
          <div
            tabIndex={0}
            role="group"
            aria-label={`${formatHour(hour.timestamp)}: ${degrees(hour.temperature)}, ${hour.condition}`}
            className="flex min-w-0 cursor-default flex-col items-center gap-1 rounded-lg bg-background/20 p-2 transition-colors hover:bg-background/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span className="whitespace-nowrap text-[11px] text-muted-foreground">{formatHour(hour.timestamp)}</span>
            <WeatherIcon code={hour.iconCode} className="h-5 w-5 text-primary" />
            <span className="text-sm font-semibold">{degrees(hour.temperature)}</span>
            {settings.feels !== false && hour.windChill !== null && hour.windChill !== hour.temperature && (
              <span className="whitespace-nowrap text-[11px] text-muted-foreground">FL {Math.round(hour.windChill)}°</span>
            )}
            {settings.rain !== false && hour.lop > 0 && (
              <span className="flex items-center gap-0.5 text-[11px] text-blue-400">
                <Droplets className="h-2.5 w-2.5" />
                {hour.lop}%
              </span>
            )}
            {settings.wind !== false && <span className="whitespace-nowrap text-[11px] text-muted-foreground">{hour.windSpeed}km/h</span>}
          </div>
        </GlassTip>
      ))}
    </div>
  );
}

function Rain({ h, settings, data }: WeatherCardProps) {
  const hours = useMemo(() => precipitationNext(data.hourly, Number(settings.hours ?? 12)), [data.hourly, settings.hours]);
  const points = useMemo(() => hours.map((hour) => ({ at: hour.timestamp, value: hour.chance })), [hours]);
  if (!hours.length) return <p className="text-sm text-muted-foreground">No hourly forecast right now.</p>;
  const peak = hours.reduce((a, b) => (b.chance > a.chance ? b : a));
  return (
    <>
      <p className="mb-2 truncate text-sm text-muted-foreground">
        {peak.chance === 0 ? (
          `None expected in the next ${hours.length} h`
        ) : (
          <>
            Up to <span className="font-semibold text-foreground">{peak.chance}%</span> around {formatHour(peak.timestamp)}, next {hours.length} h
          </>
        )}
      </p>
      <HourChart points={points} style={settings.style as ChartStyle} height={Math.min(320, bodyPx(h) - LINE)} name="Chance of precipitation" color={RAIN} format={(n) => `${Math.round(n)}%`} max={100} numbers />
    </>
  );
}

function TempBar({ high, low }: { high: number | null; low: number | null }) {
  const min = -30;
  const max = 40;
  const range = max - min;

  const normalize = (v: number) => Math.max(0, Math.min(100, ((v - min) / range) * 100));

  const left = low !== null ? normalize(low) : high !== null ? normalize(high) - 5 : 30;
  const right = high !== null ? normalize(high) : low !== null ? normalize(low) + 5 : 35;

  return (
    <div className="h-1.5 w-24 rounded-full bg-background/50 relative overflow-hidden shrink-0">
      <div
        className="absolute h-full rounded-full"
        style={{
          left: `${left}%`,
          width: `${Math.max(right - left, 3)}%`,
          background: "linear-gradient(90deg, hsl(210 80% 60%), hsl(30 90% 55%))",
        }}
      />
    </div>
  );
}

function Day({ day, w, details, night }: { day: DayForecast; w: number; details: boolean; night: boolean }) {
  const wet = day.dayPrecipitation || day.nightPrecipitation;
  return (
    <li className="rounded-lg px-2 py-2 transition-colors hover:bg-background/30">
      <div className="flex h-6 items-center gap-3">
        <span className={`shrink-0 truncate text-sm font-medium ${w > 1 ? "w-24" : "w-20"}`}>{day.dayName}</span>
        <div className="flex w-20 shrink-0 items-center gap-1">
          <span className="w-9 text-right text-sm font-semibold">{day.high !== null && `${day.high}°`}</span>
          <span className="w-9 text-right text-sm text-muted-foreground">{day.low !== null && `${day.low}°`}</span>
        </div>
        {w > 1 && <TempBar high={day.high} low={day.low} />}
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <WeatherIcon code={day.dayIcon || day.nightIcon} className="h-5 w-5 shrink-0 text-primary" />
          {wet && (
            <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-blue-400">
              <Droplets className="h-3 w-3" />
              {wet}
            </span>
          )}
          {w > 1 && <span className="truncate text-xs text-muted-foreground">{day.dayCondition || day.nightCondition}</span>}
        </div>
        {details && (
          <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
            {day.dayWindSummary && (
              <span className="flex max-w-[180px] items-center gap-1">
                <Wind className="h-3 w-3 shrink-0" />
                <span className="truncate">{day.dayWindSummary}</span>
              </span>
            )}
            {day.dayUv && (
              <span className="flex items-center gap-1">
                <Sun className="h-3 w-3 shrink-0" />
                UV {day.dayUv}
              </span>
            )}
            {day.dayHumidity > 0 && (
              <span className="flex items-center gap-1">
                <Droplets className="h-3 w-3 shrink-0" />
                {day.dayHumidity}%
              </span>
            )}
          </div>
        )}
      </div>
      {night && day.dayCondition && day.nightCondition && <p className="truncate pt-1 text-xs text-muted-foreground">Night: {day.nightCondition}</p>}
    </li>
  );
}

function Forecast({ w, h, settings, data }: WeatherCardProps) {
  const night = h > 2 && settings.night !== false;
  const cap = Math.max(1, Math.floor(bodyPx(h) / (DAY_PX + (night ? 20 : 0))));
  const days = data.dailyForecasts.slice(0, Math.min(Number(settings.days ?? 7), cap));
  if (!days.length) return <p className="text-sm text-muted-foreground">No forecast right now.</p>;
  return (
    <ul className="-mx-2">
      {days.map((day) => (
        <Day key={day.dayName} day={day} w={w} details={w === 3 && settings.details !== false} night={night} />
      ))}
    </ul>
  );
}

function SunMoon({ w, h, settings, data, squeezed }: WeatherCardProps) {
  const { sunrise, sunset } = data.sunTimes;
  const moon = getMoonPhase();
  const minutes = Math.floor((Date.parse(sunset) - Date.parse(sunrise)) / 60_000);
  const small = h === 1;
  const Tile = small ? StatChip : BigTile;
  const bar = (w * h > 1 || squeezed) && settings.daylight !== false;
  return (
    <div className={small && w > 1 ? "grid grid-cols-2 items-center gap-6" : "space-y-4"}>
      <div className={`grid grid-cols-2 ${small ? "gap-2" : "gap-4"}`}>
        <Tile icon={Sunrise} tone="text-amber-400" label="Sunrise" value={formatTime(sunrise)} />
        <Tile icon={Sunset} tone="text-orange-400" label="Sunset" value={formatTime(sunset)} />
        <Tile icon={Sun} tone="text-yellow-400" label="Day Length" value={Number.isNaN(minutes) ? "--" : `${Math.floor(minutes / 60)}h ${minutes % 60}m`} />
        <Tile icon={moon.emoji} label={`${moon.illumination}% illuminated`} value={moon.phase} />
      </div>
      {bar && <DaylightBar data={data} />}
    </div>
  );
}

function WindDetails({ w, h, settings, data }: WeatherCardProps) {
  const { current, hourly } = data;
  const small = h === 1;
  const Tile = small ? StatChip : BigTile;
  const chart = w * h > 1 && settings.chart !== false && hourly.length > 0;
  const points = useMemo(() => hourly.slice(0, Number(settings.hours ?? 12)).map((hour) => ({ at: hour.timestamp, value: hour.windSpeed })), [hourly, settings.hours]);
  return (
    <div className={small && chart ? "grid grid-cols-2 items-center gap-6" : "space-y-4"}>
      <div className={`grid grid-cols-2 ${small ? "gap-2" : "gap-4"}`}>
        <Tile icon={Wind} tone="text-blue-400" label="Speed" value={`${current.windSpeed} km/h`} />
        <Tile icon={Wind} tone="text-blue-300" label="Gusts" value={current.windGust === null ? "--" : `${current.windGust} km/h`} />
        <Tile icon={Eye} tone="text-muted-foreground" label="Direction" value={current.windDirection} />
        <Tile icon={Thermometer} tone="text-cyan-400" label="Wind Chill" value={current.windChill !== null ? `${current.windChill}°C` : "--"} />
      </div>
      {chart && (
        <HourChart
          points={points}
          style={settings.style as ChartStyle}
          height={small ? bodyPx(h) : Math.min(320, bodyPx(h) - 224)}
          name="Wind speed"
          color={INFO}
          format={(n) => `${Math.round(n)} km/h`}
        />
      )}
    </div>
  );
}

export const CurrentCard = weatherCard(Current, CloudSun);
export const HourlyCard = weatherCard(Hourly, Clock);
export const RainCard = weatherCard(Rain, Umbrella);
export const ForecastCard = weatherCard(Forecast, CalendarDays);
export const SunMoonCard = weatherCard(SunMoon, Sun);
export const WindCard = weatherCard(WindDetails, Wind);
