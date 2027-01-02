import { toast } from "@/lib/app/toast";
import { AmbientSoundManager } from "@/modules/tasks/AmbientSound";
import { Switch } from "@/components/ui/switch";
import { Row } from "@/components/views/settings/rows";
import { capacitySettings, useCapacitySettings } from "@/lib/settings/capacitySettings";
import { TimeField } from "@/components/ui/field-controls";

export function EngineSettings() {
  const capacity = useCapacitySettings();
  return (
    <>
      <Row
        title="Work day starts"
        description="Free time for the Fits today? bar counts from here, or from now once the day has started."
      >
        <TimeField
          value={capacity.dayStart}
          aria-label="Work day starts"
          onChange={(v) => {
            if (!capacitySettings.setTime("dayStart", v)) toast.error("The work day has to start before it ends.");
          }}
          className="w-32 px-2"
        />
      </Row>
      <Row
        title="Work day ends"
        description="Free time stops here. Timed events in the Google calendar picked in The Horizon are taken out of it."
      >
        <TimeField
          value={capacity.dayEnd}
          aria-label="Work day ends"
          onChange={(v) => {
            if (!capacitySettings.setTime("dayEnd", v)) toast.error("The work day has to end after it starts.");
          }}
          className="w-32 px-2"
        />
      </Row>
      <Row
        title="Schedule today button"
        description="Adds a button to the Fits today? bar that blocks time in your Google calendar for today's estimated tasks, in the free slots of the work day. Nothing is added until you press it."
      >
        <Switch checked={capacity.autoSchedule} onCheckedChange={capacitySettings.setAutoSchedule} />
      </Row>
      <Row
        title="Focus sounds"
        description="Pick a sound under the Pomodoro timer and it plays while a focus phase runs. Brown, pink and white noise and rain are built in; add your own loops here (a café recording, music), up to 20 MB each, kept on this device."
      >
        <AmbientSoundManager />
      </Row>
    </>
  );
}
