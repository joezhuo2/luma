import { Cloud, CloudDrizzle, CloudLightning, CloudRain, CloudSnow, CloudSun, Moon, MoonStar, Sun } from "lucide-react";
import { CardLine, CardSections } from "@/components/cards/CardFrame";
import { useSkyScene } from "@/hooks/useSkyScene";
import { auroraStrength, pineRidge } from "@/lib/weather/atmosphereScene";
import { useAtmosphere } from "@/lib/weather/atmosphereStore";
import { weatherNudge } from "@/lib/weather/weatherNudge";
import { HomeCard, type HomeCardProps, homeSize } from "../HomeCard";

function HomeWeatherIcon({ code, className = "w-6 h-6" }: { code: number; className?: string }) {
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
  if (code === 30 || code === 31) return <MoonStar {...props} />;
  if (code === 32) return <Moon {...props} />;
  if (code === 38) return <CloudSnow {...props} />;
  return <Cloud {...props} />;
}

const HOME_RIDGE = pineRidge(5, 1000, 36);
const degrees = (n: number | null | undefined) => (n == null ? "--" : `${Math.round(n)}°`);

export function WeatherWidget({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const { cityId, weatherEffects: effects, aurora, backdropUrl } = useAtmosphere();
  const { data, phase, weather, failed } = useSkyScene();
  const [first, next] = data?.dailyForecasts ?? [];
  const high = first?.high ?? next?.high ?? null;
  const low = first?.low ?? next?.low ?? null;
  const nudge = weatherNudge(data);
  const rain = effects && (weather.precip === "rain" || weather.precip === "sleet");
  const snow = effects && (weather.precip === "snow" || weather.precip === "sleet");
  const now = Date.now();
  const hours = (data?.hourly ?? []).filter((hour) => Date.parse(hour.timestamp) > now);

  return (
    <HomeCard
      space="atmosphere"
      icon={CloudSun}
      onOpen={onClick}
      loading={!data && !!cityId && !failed}
      spaceProps={{ "data-phase": phase, style: { "--aurora": auroraStrength(phase), "--cloud": effects ? weather.cloud : 0 } as React.CSSProperties }}
      scene={
        <span aria-hidden="true" className="home-atmo-scene">
          {backdropUrl && (
            <>
              <span className="home-atmo-image" style={{ backgroundImage: `url("${backdropUrl}")` }} />
              <span className="home-atmo-tint" />
            </>
          )}
          {aurora && <span className="home-atmo-aurora" />}
          {effects && weather.cloud > 0 && <span className="home-atmo-clouds" />}
          {aurora && (
            <svg className="home-atmo-pines" viewBox="0 0 1000 100" preserveAspectRatio="none">
              <path d={HOME_RIDGE} />
            </svg>
          )}
          {effects && weather.fog && <span className="home-atmo-fog" />}
          {rain && <span className="home-atmo-precip" data-kind="rain" />}
          {snow && <span className="home-atmo-precip" data-kind="snow" />}
          {effects && weather.lightning && <span className="home-atmo-flash" />}
        </span>
      }
    >
      {!data ? (
        <>
          <p className="text-sm font-semibold">{cityId ? "Weather is unavailable" : "Pick your city"}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {cityId ? "Check your connection. Luna tries again every 10 minutes." : "Open The Atmosphere to choose where the weather is for."}
          </p>
        </>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={
            <>
              <div className="flex items-center gap-3">
                <HomeWeatherIcon code={data.current.iconCode} className="h-8 w-8 shrink-0 text-primary" />
                <p className="text-3xl font-semibold tabular-nums">{data.current.temperature === null ? "--" : `${Math.round(data.current.temperature)}°C`}</p>
                {high !== null && low !== null && (
                  <p className="text-xs tabular-nums text-muted-foreground">
                    H:{high}° L:{low}°
                  </p>
                )}
              </div>
              <p className="mt-1 truncate text-sm text-muted-foreground">
                {data.current.condition} · {data.cityName}
              </p>
              {nudge && <p className="mt-1 truncate text-sm text-primary">{nudge}</p>}
            </>
          }
          topPx={nudge ? 84 : 60}
          label="Next hours"
          items={hours}
          more={false}
          row={(hour) => (
            <CardLine key={hour.timestamp} icon={<HomeWeatherIcon code={hour.iconCode} className="h-4 w-4 shrink-0 text-primary" />} end={`${hour.lop > 0 ? `${hour.lop}% · ` : ""}${degrees(hour.temperature)}`}>
              {new Date(hour.timestamp).toLocaleTimeString("en-US", { hour: "numeric" })}
            </CardLine>
          )}
          extraPx={144}
          extra={
            big && (
              <ul aria-label="Next days">
                {data.dailyForecasts.slice(0, 6).map((day, i) => (
                  <CardLine key={`${day.dayName}-${i}`} icon={<HomeWeatherIcon code={day.dayIcon} className="h-4 w-4 shrink-0 text-primary" />} end={`${degrees(day.high)} / ${degrees(day.low)}`}>
                    {day.dayName}
                  </CardLine>
                ))}
              </ul>
            )
          }
        />
      )}
    </HomeCard>
  );
}
