import { Switch } from "@/components/ui/switch";
import { Row } from "@/components/views/settings/rows";
import { atmosphere, useAtmosphere } from "@/lib/weather/atmosphereStore";
import { ImagePicker, PercentSlider } from "@/components/views/settings/inputs";

export function AtmosphereSettings() {
  const sky = useAtmosphere();
  return (
    <>
      <Row
        title="Weather effects"
        description="Clouds, rain, snow, fog and lightning over the Living Sky, following the current conditions."
      >
        <Switch checked={sky.weatherEffects} onCheckedChange={atmosphere.setWeatherEffects} />
      </Row>
      <Row
        title="Aurora"
        description="Northern lights over a pine treeline, bending toward your cursor. Brightest at night, faint by day. Works with weather effects: clouds and rain pass in front of it."
      >
        <Switch checked={sky.aurora} onCheckedChange={atmosphere.setAurora} />
      </Row>
      <Row
        title="Update location on launch"
        description="Once at the start of every launch, picks the nearest Environment Canada location to where you are. Your position is read once, not stored or sent anywhere. Needs Windows location services; if it cannot be found, your chosen location stays."
      >
        <Switch checked={sky.autoLocate} onCheckedChange={atmosphere.setAutoLocate} />
      </Row>
      <Row
        title="Background image"
        description="Shown behind the page and the Home box, under frosted glass, with the sky's tint and effects drawn over it. A misty forest lake by default; choose a PNG or JPEG of your own (stored on this device only), or remove yours to go back to the default."
      >
        <ImagePicker imageUrl={sky.imageUrl} custom={sky.customImage} onChoose={atmosphere.setImage} onClear={atmosphere.clearImage} />
      </Row>
      {sky.imageUrl && (
        <Row
          title="Image blur"
          description="How much the glass blurs the background image, from sharp (0%) to heavily frosted (100%)."
        >
          <PercentSlider value={sky.imageBlur} label="Image blur" onCommit={atmosphere.setImageBlur} />
        </Row>
      )}
    </>
  );
}
