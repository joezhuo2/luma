import { lazyCard } from "@/components/cards/lazyCard";
import { weatherCards } from "./specs";

const main = () => import("./WeatherCards");
const air = () => import("./AirSunCards");

export default weatherCards({
  now: lazyCard(() => main().then((m) => ({ default: m.CurrentCard }))),
  hourly: lazyCard(() => main().then((m) => ({ default: m.HourlyCard }))),
  precipitation: lazyCard(() => main().then((m) => ({ default: m.RainCard }))),
  forecast: lazyCard(() => main().then((m) => ({ default: m.ForecastCard }))),
  air: lazyCard(() => air().then((m) => ({ default: m.AirQualityCard }))),
  uv: lazyCard(() => air().then((m) => ({ default: m.UvCard }))),
  sun: lazyCard(() => main().then((m) => ({ default: m.SunMoonCard }))),
  wind: lazyCard(() => main().then((m) => ({ default: m.WindCard }))),
});
