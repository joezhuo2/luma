import { m } from "framer-motion";
import { CardControls } from "@/components/cards/CardControls";
import { CardGrid } from "@/components/cards/CardGrid";
import { useWeather } from "@/hooks/useWeather";
import { atmosphere, useAtmosphere } from "@/lib/weather/atmosphereStore";
import { AirQualityCard, UvCard } from "@/modules/weather/AirSunCards";
import { CityPicker } from "@/modules/weather/CityPicker";
import { weatherCards } from "@/modules/weather/specs";
import { CurrentCard, ForecastCard, HourlyCard, RainCard, SunMoonCard, WindCard } from "@/modules/weather/WeatherCards";

export const CARDS = weatherCards({
  now: CurrentCard,
  hourly: HourlyCard,
  precipitation: RainCard,
  forecast: ForecastCard,
  air: AirQualityCard,
  uv: UvCard,
  sun: SunMoonCard,
  wind: WindCard,
});

export default function WeatherPage() {
  const { cityId } = useAtmosphere();
  const { data, isLoading, error } = useWeather(cityId);

  if (!cityId || (!data && error)) {
    return (
      <m.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="glass-card p-6 flex flex-wrap items-center justify-between gap-4">
        <div role="status">
          <p className="font-medium">{cityId ? "Weather is unavailable" : "Pick your city"}</p>
          <p className="text-sm text-muted-foreground mt-1">
            {cityId ? "Check your connection. Luna tries again every 10 minutes." : "Forecasts come from Environment Canada, so only Canadian cities are covered."}
          </p>
        </div>
        <CityPicker cityId={cityId ?? ""} onChange={atmosphere.setCity} />
      </m.div>
    );
  }

  return (
    <m.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <CityPicker cityId={cityId} cityName={data?.cityName} onChange={atmosphere.setCity} />
        <CardControls page="weather" cards={CARDS} />
      </header>
      {isLoading && (
        <span role="status" className="sr-only">
          Loading the weather
        </span>
      )}
      <CardGrid page="weather" cards={CARDS} />
      {data && (
        <p className="text-[11px] text-muted-foreground text-center">
          Last updated: {new Date(data.lastUpdated).toLocaleString("en-US")} · Data from Environment and Climate Change Canada
        </p>
      )}
    </m.div>
  );
}
