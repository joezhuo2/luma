import { suspendedCard } from "@/components/cards/suspendedCard";
import { weatherCards } from "./specs";

const main = () => import("./WeatherCards");
const air = () => import("./AirSunCards");

export default weatherCards({
  now: suspendedCard(() => main().then((m) => ({ default: m.CurrentCard }))),
  hourly: suspendedCard(() => main().then((m) => ({ default: m.HourlyCard }))),
  precipitation: suspendedCard(() => main().then((m) => ({ default: m.RainCard }))),
  forecast: suspendedCard(() => main().then((m) => ({ default: m.ForecastCard }))),
  air: suspendedCard(() => air().then((m) => ({ default: m.AirQualityCard }))),
  uv: suspendedCard(() => air().then((m) => ({ default: m.UvCard }))),
  sun: suspendedCard(() => main().then((m) => ({ default: m.SunMoonCard }))),
  wind: suspendedCard(() => main().then((m) => ({ default: m.WindCard }))),
});
