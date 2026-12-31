import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { FolderOpen } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Heading, type RowComponent } from "@/modules/taskbar/rows";
import { Choice } from "@/modules/taskbar/TaskbarSettingsSection";
import { FILES_CHANGED_EVENT, filesApi, type FilesConfig, type FilesInfo } from "./api";
import { MenuSettings } from "./MenuSettings";
import { firstMenu, type MenuItem } from "./menu";

const words = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function FilesSettingsSection({ Row }: { Row: RowComponent }) {
  const [info, setInfo] = useState<FilesInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => filesApi.info().then((next) => {
    setInfo(next);
    setError(null);
  }, (err: unknown) => setError(words(err))), []);

  useEffect(() => {
    void refresh();
    let gone = false;
    let stop: (() => void) | undefined;
    const again = () => void refresh();
    window.addEventListener("focus", again);
    void import("@tauri-apps/api/event")
      .then(({ listen }) => listen(FILES_CHANGED_EVENT, again))
      .then((unlisten) => (gone ? unlisten() : (stop = unlisten)), () => undefined);
    return () => {
      gone = true;
      stop?.();
      window.removeEventListener("focus", again);
    };
  }, [refresh]);

  if (!info) {
    return error ? (
      <Row title="Luna Files" description={error}>
        <Button variant="outline" size="sm" onClick={() => void refresh()}>
          Try again
        </Button>
      </Row>
    ) : null;
  }

  const { config: c, supported, failed } = info;
  const keep = async (shown: Partial<FilesConfig>, send: () => Promise<FilesInfo>) => {
    setBusy(true);
    setInfo({ ...info, config: { ...c, ...shown } });
    try {
      setInfo(await send());
    } catch (err) {
      toast.error(words(err));
      await refresh();
    }
    setBusy(false);
  };
  const change = (changes: Partial<Omit<FilesConfig, "menu">>) => keep(changes, () => filesApi.set(changes));
  const saveMenu = (menu: MenuItem[] | null) => keep({ menu: menu ?? firstMenu() }, () => filesApi.setMenu(menu));
  const toggle = (title: string, description: string, key: "calm" | "hidden" | "extensions") => (
    <Row title={title} description={description}>
      <Switch checked={c[key]} onCheckedChange={(on) => void change({ [key]: on })} aria-label={title} />
    </Row>
  );
  const about = !supported
    ? "Needs Windows."
    : c.enabled && failed
      ? "It stopped as soon as it started, so folders open in File Explorer. Turn this off and on to try again."
      : "Win+E and folders from other apps open in Luna Files while Luna runs. Turn it off to get File Explorer back.";

  return (
    <>
      <Row title="Open folders in Luna Files" description={about}>
        <Switch checked={c.enabled} disabled={!supported || busy} onCheckedChange={(enabled) => void change({ enabled })} aria-label="Open folders in Luna Files" />
      </Row>
      {supported && (
        <>
          <Row title="Files" description="Open a window now. This works with the switch off too.">
            <IconButton icon={FolderOpen} label="Open Files" onClick={() => void filesApi.open().catch((err: unknown) => toast.error(words(err)))} />
          </Row>
          <Heading>Look</Heading>
          <Row title="Theme" description="">
            <Choice
              label="Theme"
              value={c.tone}
              options={[{ value: "system", label: "Same as Windows" }, { value: "dark", label: "Dark" }, { value: "light", label: "Light" }]}
              onChange={(tone) => void change({ tone })}
            />
          </Row>
          {toggle("Less motion", "", "calm")}
          <Heading>What it shows</Heading>
          {toggle("Hidden files", "Ctrl+H does the same in a window.", "hidden")}
          {toggle("File name extensions", "", "extensions")}
          <MenuSettings Row={Row} menu={c.menu} onSave={(menu) => void saveMenu(menu)} />
        </>
      )}
    </>
  );
}
