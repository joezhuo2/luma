import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { WeatherIcon } from "./WeatherIcon";

it.each([[22, "cloud-fog"], [23, "cloud-fog"], [24, "cloud-fog"], [25, "cloud-snow"], [26, "cloud-hail"], [27, "cloud-hail"], [5, "cloud-drizzle"]])("draws code %i as %s", (code, name) => {
  const { container } = render(<WeatherIcon code={code} />);
  expect(container.querySelector("svg")).toHaveClass(`lucide-${name}`);
});
