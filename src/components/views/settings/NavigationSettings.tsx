import { ArrowDown, ArrowUp, RotateCcw } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Row } from "@/components/views/settings/rows";
import { TAB_INFO, tabAvailable } from "@/components/layout/Navigation";
import { ALWAYS_SHOWN, navSettings, useNavSettings } from "@/lib/settings/navSettings";
import { useInstalledModules } from "@/lib/settings/installedModules";

/** Settings → Navigation: each page's place, group and visibility in the sidebar. */
export function NavigationSettings() {
  const nav = useNavSettings();
  useInstalledModules();
  const groups = [
    { bottom: false, label: "Top of the sidebar" },
    { bottom: true, label: "Pinned to the bottom" },
  ];
  return (
    <>
      {groups.map(({ bottom, label }) => {
        const ids = nav.order.filter((id) => tabAvailable(id) && nav.bottom.includes(id) === bottom);
        return (
          <div key={label} className="py-3 first:pt-0">
            <p className="text-xs uppercase tracking-widest text-muted-foreground mb-1">{label}</p>
            {ids.length === 0 && <p className="text-xs text-muted-foreground py-2">No pages here.</p>}
            {ids.map((id, i) => {
              const tab = TAB_INFO[id];
              const hidden = nav.hidden.includes(id);
              return (
                <Row
                  key={id}
                  title={tab.label}
                  description={id === ALWAYS_SHOWN ? "Always shown, so this page stays reachable." : hidden ? "Hidden from the sidebar." : "Shown in the sidebar."}
                >
                  <IconButton icon={ArrowUp} label={`Move ${tab.label} up`} variant="ghost" disabled={i === 0} onClick={() => navSettings.move(id, -1)} />
                  <IconButton icon={ArrowDown} label={`Move ${tab.label} down`} variant="ghost" disabled={i === ids.length - 1} onClick={() => navSettings.move(id, 1)} />
                  <Select value={bottom ? "bottom" : "top"} onValueChange={(v) => navSettings.setBottom(id, v === "bottom")}>
                    <SelectTrigger className="h-8 w-[6.5rem] text-xs" aria-label={`${tab.label} position`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="top" className="text-xs">Top</SelectItem>
                      <SelectItem value="bottom" className="text-xs">Bottom</SelectItem>
                    </SelectContent>
                  </Select>
                  <Switch
                    checked={!hidden}
                    disabled={id === ALWAYS_SHOWN}
                    onCheckedChange={(on) => navSettings.setHidden(id, !on)}
                    aria-label={`Show ${tab.label}`}
                  />
                </Row>
              );
            })}
          </div>
        );
      })}
      <Row title="Reset navigation" description="Back to the default order, with every page shown.">
        <Button type="button" variant="outline" size="sm" onClick={navSettings.reset}>
          <RotateCcw /> Reset
        </Button>
      </Row>
    </>
  );
}
