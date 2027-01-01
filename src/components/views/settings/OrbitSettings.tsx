import { orbitStore, useOrbitStore } from "@/lib/orbit/orbitStore";
import { dayDrafts, useDayDrafts } from "@/modules/orbit/draftDays";
import { Switch } from "@/components/ui/switch";
import { Row } from "@/components/views/settings/rows";
import { ThemedCombobox } from "@/components/ui/field-controls";
import { secondZone, useSecondZone } from "@/lib/settings/homeExtras";

const ZONE_OPTIONS = [
  { value: "", label: "None" },
  ...((Intl as unknown as { supportedValuesOf?(key: string): string[] }).supportedValuesOf?.("timeZone") ?? []).map((zone) => ({ value: zone, label: zone.replace(/_/g, " ") })),
];

export function OrbitSettings() {
  const zone = useSecondZone();
  const orbit = useOrbitStore();
  const draftDays = useDayDrafts().on;
  return (
    <>
      <Row
        title="Auto-export reviews"
        description="Writes each weekly, monthly and yearly review to Reviews/Weekly, Reviews/Monthly and Reviews/Yearly in your vault once it is ready (Sunday, the month's last day and December 31, from 6 PM), or the next time the app opens. Never overwrites a note that is already there, and leaves out the reflection, which you can add by exporting again from The Orbit."
      >
        <Switch checked={orbit.autoExport} onCheckedChange={orbitStore.setAutoExport} />
      </Row>
      <Row
        title="Auto-save daily note"
        description="Anything left unsaved in the Today card is written to that day's note at midnight, or the next time the app opens. Unsaved entries are kept on this device either way."
      >
        <Switch checked={orbit.autoSaveDaily} onCheckedChange={orbitStore.setAutoSaveDaily} />
      </Row>
      <Row
        title="Draft my day"
        description="From 8 PM, and the next morning for a day you missed, The Orbit offers a draft of the daily note from your commits, trades, calendar, tasks, focus and screen time. Nothing is written until you accept it. With an assistant picked in Settings, those facts are sent to it to write the text."
      >
        <Switch checked={draftDays} onCheckedChange={dayDrafts.setOn} />
      </Row>
      <Row title="Second time zone" description="Shows the time in another city next to the date on the Home clock.">
        <ThemedCombobox
          aria-label="Second time zone"
          className="w-56"
          value={zone}
          onChange={secondZone.set}
          placeholder="None"
          searchPlaceholder="Search cities…"
          options={ZONE_OPTIONS}
        />
      </Row>
    </>
  );
}
