import { useMemo, useState } from "react";
import { LocateFixed } from "lucide-react";
import { ThemedCombobox, type ComboboxOption } from "@/components/ui/field-controls";
import { AVAILABLE_CITIES, resolveSuggestions, useCityList, type CityOption } from "@/hooks/useWeather";
import { LocationDialog } from "@/modules/weather/LocationDialog";

function toOption(city: CityOption): ComboboxOption {
  const province = city.id.slice(0, 2).toUpperCase();
  return { value: city.id, label: city.name, hint: city.region ? `${province} · ${city.region}` : province };
}

function LocateRow({ onAsk }: { onAsk: () => void }) {
  return (
    <div className="border-b border-border/50 p-1">
      <button
        type="button"
        onClick={onAsk}
        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-foreground/80 transition-colors hover:bg-primary/20 hover:text-foreground"
      >
        <LocateFixed className="h-3.5 w-3.5 shrink-0" />
        Use my location
      </button>
    </div>
  );
}

export function CityPicker({
  cityId,
  cityName,
  onChange,
}: {
  cityId: string;
  cityName?: string;
  onChange: (id: string) => void;
}) {
  const { data: cities, isLoading } = useCityList();
  const options = useMemo(() => (cities ?? AVAILABLE_CITIES).map(toOption), [cities]);
  const suggestions = useMemo(() => resolveSuggestions(cities).map(toOption), [cities]);
  const [asking, setAsking] = useState(false);

  return (
    <>
      <ThemedCombobox
      value={cityId}
      valueLabel={cityName}
      aria-label="City"
      onChange={onChange}
      options={options}
      suggestions={suggestions}
      loading={isLoading}
      placeholder="Pick a city"
      searchPlaceholder="Search Canadian cities…"
      emptyText="No matching city"
      header={(close) => (
        <LocateRow
          onAsk={() => {
            close();
            setAsking(true);
          }}
        />
      )}
      className="w-auto min-w-[8rem] max-w-[16rem] border border-border/50 bg-background/50 px-3 py-1.5 hover:bg-background/70"
    />
    <LocationDialog open={asking} onOpenChange={setAsking} onPick={onChange} />
    </>
  );
}
