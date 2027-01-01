import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Row } from "@/components/views/settings/rows";
import { BACKDROP_IMAGES, type BackdropImage, backdropSettings, useBackdropSettings } from "@/lib/settings/backdropSettings";
import { ImagePicker, PercentSlider } from "@/components/views/settings/inputs";

const BACKDROP_LABELS: Record<BackdropImage, string> = {
  home: "The Pulse (Home)",
  settings: "Settings",
  horizon: "The Horizon",
  engine: "The Engine",
  orbit: "The Orbit",
  portal: "The Portal",
  archive: "The Archive (Home box)",
  observatory: "The Observatory",
};

/** Picks a page, then its background image, blurs and opacity. */
export function BackgroundsSettings() {
  const all = useBackdropSettings();
  const [page, setPage] = useState<BackdropImage>("horizon");
  const c = all[page];
  return (
    <>
      <Row title="Page" description="The page whose background the settings below change.">
        <Select value={page} onValueChange={(v) => setPage(v as BackdropImage)}>
          <SelectTrigger className="h-8 w-52" aria-label="Page to change the background of">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {BACKDROP_IMAGES.map((i) => (
              <SelectItem key={i} value={i}>
                {BACKDROP_LABELS[i]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
      <Row
        title="Background image"
        description="Shown behind the page and its box on the Home tab. Choose a PNG or JPEG of your own (stored on this device only), or remove yours to go back to the default."
      >
        <ImagePicker
          imageUrl={c.customUrl}
          custom={!!c.customUrl}
          onChoose={(file) => backdropSettings.setImage(page, file)}
          onClear={() => backdropSettings.clearImage(page)}
        />
      </Row>
      {page !== "archive" && (
        <Row title="Page blur" description="How much the image is blurred behind the page, from sharp (0%) to heavily frosted (100%).">
          <PercentSlider key={`${page}-page`} value={c.pageBlur} label="Page blur" onCommit={(v) => backdropSettings.setAmount(page, "pageBlur", v)} />
        </Row>
      )}
      <Row title="Home box blur" description="How much the image is blurred behind the page's box on the Home tab.">
        <PercentSlider key={`${page}-card`} value={c.cardBlur} label="Home box blur" onCommit={(v) => backdropSettings.setAmount(page, "cardBlur", v)} />
      </Row>
      <Row title="Image opacity" description="How strongly the image shows, behind both the page and its Home box. Lower lets the page's own colour through.">
        <PercentSlider key={`${page}-opacity`} value={c.opacity} label="Image opacity" onCommit={(v) => backdropSettings.setAmount(page, "opacity", v)} />
      </Row>
      <Row title="Reset" description="Puts this page's blurs and opacity back to their defaults. Keeps your image.">
        <Button type="button" variant="outline" size="sm" onClick={() => backdropSettings.resetAmounts(page)}>
          <RotateCcw /> Reset
        </Button>
      </Row>
    </>
  );
}
