import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ClipboardCopy, Download, ExternalLink, File, FileUp, Folder,Loader2, Pencil, Plus, RotateCcw, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { openExternal } from "@/lib/platform";
import { undoToast } from "@/lib/undo";
import { useTaskbar } from "@/modules/taskbar/store";
import { Heading, type RowComponent } from "@/modules/taskbar/rows";
import { converterApi } from "./api";
import { CATEGORY_LABELS, KEYS_NOTE, KIND_LABELS, vkName } from "./format";
import { IconChoice } from "./IconChoice";
import { PresetEditor } from "./PresetEditor";
import type { ConverterConfig, Preset, ToolStatus } from "./types";

const WHISPER_MODELS = ["tiny", "base", "small", "medium"];

const NEW_PRESET: Preset = {
  name: "New preset", wheel: "modify", category: "any", format: "", max_size_mb: 0, max_dim: 0, scale_pct: 0, quality: 0,
  bitrate_kbps: 0, fps: 0, rotate: 0, volume_db: 0, normalize: false, trim_silence: false, mono: false, mute: false,
  strip_metadata: false, trim_start: 0, trim_end: 0, op: "", crop: "", grayscale: false, favicon: false, lossless: false,
  strip_gps: false, fade_s: 0, speed: 1, cut_start: 0, cut_len: 0, key: 0, args: "",
};

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function Alert({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="py-2 text-xs text-destructive">
      {text}
    </p>
  ) : null;
}

function CommitSlider({ value, min, max, step, label, format, onCommit }: {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  format: (v: number) => string;
  onCommit: (v: number) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  return (
    <div className="flex items-center gap-3">
      <Slider
        className="w-40"
        min={min}
        max={max}
        step={step}
        value={[shown]}
        onValueChange={([v]) => setDraft(v)}
        onValueCommit={([v]) => {
          onCommit(v);
          setDraft(null);
        }}
        aria-label={label}
      />
      <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{format(shown)}</span>
    </div>
  );
}

function FolderInput({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => draft.trim() !== value && onCommit(draft.trim());
  return (
    <Input
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
      aria-label="Output folder"
      placeholder="C:\Users\you\Converted"
      className="h-8 w-72 text-xs"
    />
  );
}

function ToolsBlock({ Row, model, onModel }: { Row: RowComponent; model: string; onModel: (m: string) => Promise<string | null> }) {
  const [tools, setTools] = useState<ToolStatus[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(
    () =>
      converterApi.tools().then(
        (list) => setTools(list),
        (err) => setError(message(err)),
      ),
    [],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const pickModel = async (m: string) => {
    const failed = await onModel(m);
    setError(failed);
    if (!failed) await refresh();
  };

  const install = async (tool: ToolStatus) => {
    setBusy(tool.id);
    setError(null);
    const failed = await converterApi.installTool(tool.id).then(
      () => null,
      (err) => message(err),
    );
    await refresh();
    setBusy(null);
    setError(failed);
  };

  return (
    <>
      <Heading>Tools</Heading>
      <p className="py-2 text-xs text-muted-foreground">Optional programs for more targets and edits. Downloads start only when you click Install and are checked before use.</p>
      {tools?.map((tool) => (
        <Row
          key={tool.id}
          title={tool.name}
          description={`${tool.purpose}. ${tool.found ? `Found: ${tool.path ?? "yes"}` : tool.id === "whisper" ? "Not found, or the chosen model is not downloaded" : "Not found"}. ${tool.licence}.`}
        >
          <IconButton icon={ExternalLink} label={`${tool.name} website`} variant="ghost" onClick={() => void openExternal(tool.page).catch(() => undefined)} />
          {!tool.found && tool.installable && (
            <IconButton
              icon={busy === tool.id ? Loader2 : Download}
              spinning={busy === tool.id}
              label={busy === tool.id ? `Installing ${tool.name}` : `Install ${tool.name}`}
              hint={busy === tool.id ? "This can take a few minutes" : undefined}
              disabled={busy !== null}
              onClick={() => void install(tool)}
            />
          )}
        </Row>
      ))}
      <Alert text={error} />
      <Row title="Whisper model" description="Speech to text for SRT subtitles. Larger models are more accurate and slower.">
        <Select value={model} onValueChange={(m) => void pickModel(m)}>
          <SelectTrigger className="h-8 w-32 text-xs" aria-label="Whisper model">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[...new Set([...WHISPER_MODELS, model])].map((m) => (
              <SelectItem key={m} value={m} className="text-xs">
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
    </>
  );
}

function PresetsBlock({ Row, presets, keysUsable, savePresets, setPresets }: {
  Row: RowComponent;
  presets: Preset[];
  keysUsable: boolean;
  savePresets: (presets: Preset[]) => Promise<string | null>;
  setPresets: (presets: Preset[]) => void;
}) {
  const [editing, setEditing] = useState<{ index: number | null; preset: Preset } | null>(null);
  const [panel, setPanel] = useState<"import" | "restore" | null>(null);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const change = async (next: Preset[]) => {
    const failed = await savePresets(next);
    setStatus(failed ? { ok: false, text: failed } : null);
    return failed;
  };

  const remove = async (index: number) => {
    const failed = await change(presets.filter((_, j) => j !== index));
    if (!failed) undoToast(`Deleted ${presets[index].name}`, () => void change(presets));
  };

  const move = (index: number, by: number) => {
    const next = [...presets];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    void change(next);
  };

  const importText = async (json: string) => {
    try {
      const list = await converterApi.presetsImport(json);
      const added = list.length - presets.length;
      setPresets(list);
      setText("");
      setPanel(null);
      setStatus({ ok: true, text: `Imported ${added} preset${added === 1 ? "" : "s"}.` });
    } catch (err) {
      setStatus({ ok: false, text: message(err) });
    }
  };

  const exportPresets = async () => {
    try {
      await navigator.clipboard.writeText(await converterApi.presetsExport());
      toast.success("Presets copied");
    } catch (err) {
      setStatus({ ok: false, text: message(err) });
    }
  };

  const restore = async () => {
    try {
      setPresets(await converterApi.restorePresets());
      setPanel(null);
      setStatus(null);
    } catch (err) {
      setStatus({ ok: false, text: message(err) });
    }
  };

  const saveEdit = async (preset: Preset) => {
    const index = editing?.index ?? null;
    const failed = await savePresets(index === null ? [...presets, preset] : presets.map((p, i) => (i === index ? preset : p)));
    if (!failed) setEditing(null);
    return failed;
  };

  return (
    <>
      <Heading>Presets</Heading>
      <Row title="Your presets" description="Your own targets and edits, offered in the Convert tab for files of their type.">
        <IconButton icon={Plus} label="Add preset" onClick={() => setEditing({ index: null, preset: NEW_PRESET })} />
        <IconButton icon={Upload} label="Import presets" hint="Paste JSON or pick a file" onClick={() => setPanel(panel === "import" ? null : "import")} />
        <IconButton icon={ClipboardCopy} label="Copy presets as JSON" onClick={() => void exportPresets()} />
        <IconButton icon={RotateCcw} label="Restore default presets" onClick={() => setPanel(panel === "restore" ? null : "restore")} />
      </Row>
      <div className="space-y-3 py-3">
        {panel === "restore" && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="flex-1">Replace your presets with the defaults?</span>
            <Button variant="outline" size="sm" onClick={() => void restore()}>
              Replace presets
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setPanel(null)}>
              Cancel
            </Button>
          </div>
        )}
        {panel === "import" && (
          <div className="space-y-2">
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-label="Preset JSON"
              placeholder='[{ "name": "Web", "category": "image", "format": "webp" }]'
              className="min-h-24 font-mono text-xs"
            />
            <div className="flex justify-end gap-2">
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void file.text().then(importText, (err) => setStatus({ ok: false, text: message(err) }));
                }}
              />
              <Button variant="ghost" size="sm" onClick={() => fileRef.current?.click()}>
                <FileUp className="mr-1.5 h-4 w-4" />
                From file
              </Button>
              <Button variant="outline" size="sm" disabled={!text.trim()} onClick={() => void importText(text)}>
                Import
              </Button>
            </div>
          </div>
        )}
        {status &&
          (status.ok ? (
            <p role="status" className="text-xs text-muted-foreground">
              {status.text}
            </p>
          ) : (
            <Alert text={status.text} />
          ))}
        {presets.length === 0 ? (
          <p className="text-xs text-muted-foreground">No presets. Add one to see it in the Convert tab.</p>
        ) : (
          <ul aria-label="Presets" className="space-y-1">
            {presets.map((preset, i) => (
              <li key={`${i}-${preset.name}`} data-preset={preset.name} className="flex items-center gap-2 rounded-md bg-white/[0.03] py-1 pl-3 pr-1">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{preset.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[KIND_LABELS[preset.wheel], CATEGORY_LABELS[preset.category], preset.format.toUpperCase(), preset.key ? `Key ${vkName(preset.key)}` : ""].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <IconButton icon={ArrowUp} label={`Move ${preset.name} up`} variant="ghost" disabled={i === 0} onClick={() => move(i, -1)} />
                <IconButton icon={ArrowDown} label={`Move ${preset.name} down`} variant="ghost" disabled={i === presets.length - 1} onClick={() => move(i, 1)} />
                <IconButton icon={Pencil} label={`Edit ${preset.name}`} variant="ghost" onClick={() => setEditing({ index: i, preset })} />
                <IconButton icon={Trash2} label={`Delete ${preset.name}`} variant="ghost" onClick={() => void remove(i)} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {editing && (
        <PresetEditor preset={editing.preset} others={presets.filter((_, i) => i !== editing.index)} isNew={editing.index === null} keysUsable={keysUsable} onSave={saveEdit} onClose={() => setEditing(null)} />
      )}
    </>
  );
}

export function ConverterSettingsSection({ Row }: { Row: RowComponent }) {
  const usable = useTaskbar()?.config.enabled === true;
  const [config, setConfig] = useState<ConverterConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saved = useRef<ConverterConfig | null>(null);

  useEffect(() => {
    converterApi.config().then(
      (c) => {
        saved.current = c;
        setConfig(c);
      },
      (err) => setLoadError(message(err)),
    );
  }, []);

  if (loadError) return <Alert text={loadError} />;
  if (!config) return null;

  const save = async (patch: Partial<ConverterConfig>): Promise<string | null> => {
    const before = saved.current ?? config;
    const next = { ...before, ...patch };
    saved.current = next;
    setConfig(next);
    try {
      const c = await converterApi.setConfig(next);
      saved.current = c;
      setConfig(c);
      return null;
    } catch (err) {
      saved.current = before;
      setConfig(before);
      return message(err);
    }
  };

  const update = (patch: Partial<ConverterConfig>) => void save(patch).then(setError);

  const setPresets = (presets: Preset[]) => {
    const next = { ...(saved.current ?? config), presets };
    saved.current = next;
    setConfig(next);
  };

  return (
    <>
      <Row title="Save to" description="Where converted files go. Names never overwrite an existing file.">
        <IconChoice<ConverterConfig["output_mode"]>
          label="Save to"
          value={config.output_mode}
          options={[
            { value: "next_to_original", label: "Next to the original", icon: File },
            { value: "folder", label: "A folder", icon: Folder },
          ]}
          onChange={(output_mode) => update({ output_mode })}
        />
      </Row>
      {config.output_mode === "folder" && (
        <Row title="Output folder" description="The full path of the folder for converted files.">
          <FolderInput value={config.output_folder} onCommit={(output_folder) => update({ output_folder })} />
        </Row>
      )}
      <Row title="Replace original" description="Moves the original to the Recycle Bin after a successful conversion.">
        <Switch checked={config.replace_original} onCheckedChange={(replace_original) => update({ replace_original })} aria-label="Replace original" />
      </Row>
      <Row title="Hardware encoding" description="Uses the GPU for MP4 when one is available.">
        <Switch checked={config.hardware_encoding} onCheckedChange={(hardware_encoding) => update({ hardware_encoding })} aria-label="Hardware encoding" />
      </Row>
      <Row title="Parallel files" description="Images and audio convert this many files at once.">
        <CommitSlider value={config.parallel_jobs} min={1} max={8} step={1} label="Parallel files" format={String} onCommit={(parallel_jobs) => update({ parallel_jobs })} />
      </Row>
      <Row title="Sounds" description="A chime when a conversion starts and ends.">
        <Switch checked={config.sounds} onCheckedChange={(sounds) => update({ sounds })} aria-label="Sounds" />
      </Row>
      <Row title="Copy when done" description="Copies the converted files to the clipboard.">
        <Switch checked={config.copy_to_clipboard} onCheckedChange={(copy_to_clipboard) => update({ copy_to_clipboard })} aria-label="Copy when done" />
      </Row>
      <Row title="Explorer menu" description={`Adds Convert with Luna to the right-click menu in File Explorer.${usable ? "" : ` ${KEYS_NOTE}`}`}>
        <Switch checked={config.context_menu} disabled={!usable} onCheckedChange={(context_menu) => update({ context_menu })} aria-label="Explorer menu" />
      </Row>
      <Alert text={error} />
      <p className="py-3 text-xs text-muted-foreground">The Convert the Explorer selection and Convert the clipboard hotkeys are under Keyboard shortcuts.</p>
      <PresetsBlock Row={Row} presets={config.presets} keysUsable={usable} savePresets={(presets) => save({ presets })} setPresets={setPresets} />
      <ToolsBlock Row={Row} model={config.whisper_model} onModel={(whisper_model) => save({ whisper_model })} />
    </>
  );
}
