import { Button } from "@/components/ui/button";
import { Row } from "@/components/views/settings/rows";
import { isDesktop } from "@/lib/native/platform";
import { installedModules, useInstalledModules } from "@/lib/settings/installedModules";
import { MODULE_IDS, moduleById } from "@/modules/registry";

/** Settings → Packages: install or uninstall each section. Uninstalling keeps its data. */
export function ModuleSettings() {
  const { uninstalled } = useInstalledModules();
  const desktop = isDesktop();
  return (
    <>
      {MODULE_IDS.map((id) => {
        const { label, description, icon: Icon, core, desktopOnly } = moduleById[id];
        const installed = !uninstalled.includes(id);
        const note = desktopOnly && !desktop ? " Needs the desktop app." : "";
        return (
          <Row
            key={id}
            title={label}
            description={`${description}${note}${core ? " Built in." : installed ? "" : " Not installed. Your data is kept."}`}
          >
            <Icon className="w-4 h-4 text-muted-foreground" aria-hidden />
            {core ? null : installed ? (
              <Button variant="outline" size="sm" onClick={() => installedModules.uninstall(id)} aria-label={`Uninstall ${label}`}>
                Uninstall
              </Button>
            ) : (
              <Button size="sm" onClick={() => installedModules.install(id)} aria-label={`Install ${label}`}>
                Install
              </Button>
            )}
          </Row>
        );
      })}
    </>
  );
}
