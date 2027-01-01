import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Row } from "@/components/views/settings/rows";
import { clearCalendarCache } from "@/hooks/useGoogleCalendar";
import { type BlurLevel, MAX_CACHE_MINUTES, MAX_UNLOAD_DELAY, perfSettings, usePerfSettings } from "@/lib/settings/perfSettings";
import { NumberInput } from "@/components/views/settings/inputs";

export function PerformanceSettings({ desktop }: { desktop: boolean }) {
  const perf = usePerfSettings();
  return (
    <>
      <Row
        title="Performance mode"
        description="Turns the four switches below, from Load views on demand to Still backdrops, on or off together and sets Blur to Off or back to Full. It shows as on only while all four are on and Blur is Off; change any of them on its own to fine-tune. The Nebula, Terminal and Portal keep running in the background as usual."
      >
        <Switch checked={perf.performanceMode} onCheckedChange={perfSettings.setPerformanceMode} />
      </Row>
      <Row
        title="Load views on demand"
        description="Pulse, Engine, Horizon, Vault, Atmosphere, Archive and Settings load the first time you open them. Off fetches the three you open most in the background after startup."
      >
        <Switch checked={perf.lazyViews} onCheckedChange={(on) => perfSettings.setSwitch("lazyViews", on)} />
      </Row>
      <Row
        title="Free cached data sooner"
        description="Data no page is using is dropped after the time below instead of five minutes. A page reopened within that time shows its data at once; later it loads again."
      >
        <Switch checked={perf.freeCache} onCheckedChange={(on) => perfSettings.setSwitch("freeCache", on)} />
      </Row>
      {perf.freeCache && (
        <Row
          title="Free cached data after"
          description={`How long unused data is kept before it is freed, from 1 to ${MAX_CACHE_MINUTES} minutes.`}
        >
          <NumberInput
            value={perf.cacheMinutes}
            min={1}
            max={MAX_CACHE_MINUTES}
            unit="minutes"
            label="Cached data lifetime in minutes"
            onCommit={perfSettings.setCacheMinutes}
          />
        </Row>
      )}
      <Row
        title="Reduce transitions"
        description="Page transitions and animations jump straight to their end state. Loading spinners, switches and sliders keep moving. Backdrops have their own switch."
      >
        <Switch checked={perf.reduceTransitions} onCheckedChange={(on) => perfSettings.setSwitch("reduceTransitions", on)} />
      </Row>
      <Row
        title="Still backdrops"
        description="The backdrops behind every page (stars, aurora, rain, nebula, sparkles) hold one frame instead of animating, which also takes the load off the GPU. Nothing running in the Nebula, Terminal or Portal is affected."
      >
        <Switch checked={perf.stillBackdrops} onCheckedChange={(on) => perfSettings.setSwitch("stillBackdrops", on)} />
      </Row>
      {!perf.stillBackdrops && (
        <Row
          title="Backdrop frame rate"
          description="Half draws the animated backdrops at half their usual frame rate, which roughly halves the work they take. The motion looks a little less smooth."
        >
          <Select value={String(perf.backdropFrameScale)} onValueChange={perfSettings.setBackdropFrameScale}>
            <SelectTrigger className="h-8 w-28" aria-label="Backdrop frame rate">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">Full</SelectItem>
              <SelectItem value="0.5">Half</SelectItem>
            </SelectContent>
          </Select>
        </Row>
      )}
      <Row
        title="Blur"
        description="The frosted-glass blur behind panels, menus and dialogs. Reduced keeps the glass with a much smaller blur; Off replaces it with solid panels, which takes a large share of the drawing work off the GPU."
      >
        <Select value={perf.blur} onValueChange={(v) => perfSettings.setBlur(v as BlurLevel)}>
          <SelectTrigger className="h-8 w-28" aria-label="Blur">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="full">Full</SelectItem>
            <SelectItem value="reduced">Reduced</SelectItem>
            <SelectItem value="off">Off</SelectItem>
          </SelectContent>
        </Select>
      </Row>
      <Row
        title="Refresh in the background"
        description="Weather and the calendar events used for reminders keep refreshing while the window is hidden or minimised. Off pauses that until you return; reminders you set still arrive on time."
      >
        <Switch checked={perf.backgroundRefresh} onCheckedChange={(on) => perfSettings.setSwitch("backgroundRefresh", on)} />
      </Row>
      <Row
        title="Cache calendar events"
        description="Keeps the last Google Calendar events fetched on this device, so The Horizon, Home and reminders show them at once on launch while fresh ones load in the background. Off deletes the saved copy."
      >
        <Switch
          checked={perf.cacheCalendar}
          onCheckedChange={(on) => {
            perfSettings.setSwitch("cacheCalendar", on);
            if (!on) clearCalendarCache();
          }}
        />
      </Row>
      <Row
        title="Still button borders"
        description="The light circling the border of buttons in the default theme holds still, so buttons on screen stop asking the GPU for a new frame. Still backdrops stops it too."
      >
        <Switch checked={perf.stillButtons} onCheckedChange={(on) => perfSettings.setSwitch("stillButtons", on)} />
      </Row>
      <Row
        title="No card glow"
        description="Cards in the default theme stop lighting up around the cursor, so moving the mouse over them no longer redraws them."
      >
        <Switch checked={perf.noCardGlow} onCheckedChange={(on) => perfSettings.setSwitch("noCardGlow", on)} />
      </Row>
      <Row
        title="Smooth scrolling"
        description="The mouse wheel eases each scroll to its stop instead of moving in steps. Off by default: the native scroll answers the wheel at once. Off while your system asks for reduced motion."
      >
        <Switch checked={perf.smoothScroll} onCheckedChange={(on) => perfSettings.setSwitch("smoothScroll", on)} />
      </Row>
      {desktop && (
        <Row
          title="Unload the log box when closed"
          description="The box window is closed each time you dismiss it instead of staying loaded out of sight, which frees its memory. It takes a moment longer to open."
        >
          <Switch checked={perf.unloadCommandBox} onCheckedChange={(on) => perfSettings.setSwitch("unloadCommandBox", on)} />
        </Row>
      )}
      {desktop && (
        <Row
          title="Portal unload delay"
          description={`How long a Portal app with "Keep loaded in background" turned off (right-click its tab), or an Arcade game, can stay hidden before it is closed to free memory. 0 closes it as soon as you switch away. Up to ${MAX_UNLOAD_DELAY} seconds.`}
        >
          <NumberInput
            value={perf.unloadDelay}
            min={0}
            max={MAX_UNLOAD_DELAY}
            unit="seconds"
            label="Unload delay in seconds"
            onCommit={perfSettings.setUnloadDelay}
          />
        </Row>
      )}
    </>
  );
}
