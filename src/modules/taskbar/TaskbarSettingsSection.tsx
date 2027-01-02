import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "@/lib/app/toast";
import { X } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import KeyDialog from "@/components/KeyDialog";
import { formatAccelerator } from "@/lib/native/hotkey";
import { taskbarApi } from "./api";
import { Heading, type RowComponent } from "./rows";
import { DEFAULT_CONFIG, TASKBAR_ITEMS, withItem, type TaskbarConfig, type TaskbarItem } from "./settings";
import { changeTaskbar, useTaskbar } from "./store";
import { QUOTE_RANGES, type Stocks } from "./types";

const ITEM_LABELS: Record<TaskbarItem, [string, string]> = {
  mail: ["Mail", "Counts what needs you. This icon and the next five show only while their page is installed."],
  tasks: ["Tasks", "Counts what is left today, or everything left once today is done."],
  trades: ["Ledger", "Counts fills you have not seen. Hover for today's result."],
  financials: ["Vault", "Counts card payments due this week."],
  observatory: ["Observatory", "Counts cards to review."],
  orbit: ["Habits", "Counts what is left today."],
  weather: ["Weather", "In the Luna pill."],
  cpu: ["CPU ring", "The inner ring is its temperature."],
  ram: ["RAM ring", ""],
  igpu: ["Integrated GPU ring", "Shown only when the PC has one."],
  gpu: ["GPU ring", "The inner ring is its temperature. Hidden while the GPU sleeps."],
  disk: ["Disk ring", ""],
  network: ["Network ring", ""],
  limits: ["AI plan ring", "Click it for the next plan, right-click for all of them."],
  github: ["GitHub", "Reviews and issues that wait for you."],
  time: ["Screen time", "How long the app in front was used today."],
  wallpaper: ["Next wallpaper button", ""],
  clock: ["Clock", ""],
  calendar: ["Calendar", "Counts the events left today."],
};

const UTILITY_ITEMS: TaskbarItem[] = ["time", "github"];

const PILL_LABELS: Record<keyof TaskbarConfig["pill"], string> = {
  media: "Music",
  focus: "Focus timer",
  events: "Next event and exam",
  notifications: "Notifications",
  volume: "Volume changes",
  privacy: "Microphone and camera in use",
  codes: "Login codes",
  claude: "Claude Code sessions",
  nova: "Nova chats",
  converter: "File conversions",
  stock: "Pinned stock",
  money: "Order fills, trading rules and budgets",
  mail: "Mail",
  modes: "Modes and free time",
};

const KEY_LABELS: Record<keyof TaskbarConfig["takeover"], [string, string]> = {
  start: ["Start", "Win"],
  switcher: ["App switcher", "Alt+Tab"],
  sameApp: ["Windows of the same app", "Alt+` (the key left of 1)"],
  clipboard: ["Clipboard history", "Win+V"],
  quick: ["Quick settings", "Win+A"],
  copyText: ["Copy text from the screen", "Win+Shift+T"],
  capture: ["Screenshots and recording", "Print Screen and the two keys below. Off, Windows keeps them."],
};

const CAPTURE_KEYS = { captureKey: "Screenshot", recordKey: "Screen recording" } as const;

function CaptureKey({ field, title, description, Row }: { field: keyof typeof CAPTURE_KEYS; title: string; description: string; Row: RowComponent }) {
  const { config } = useTaskbar();
  const [open, setOpen] = useState(false);
  const other = field === "captureKey" ? "recordKey" : "captureKey";
  return (
    <Row title={title} description={description}>
      <Button variant="outline" size="sm" aria-label={`Change the ${title.toLowerCase()} key`} onClick={() => setOpen(true)}>
        {formatAccelerator(config[field])}
      </Button>
      <KeyDialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        description={description}
        current={config[field]}
        fallback={DEFAULT_CONFIG[field]}
        usedBy={(key) => key === config[other] && CAPTURE_KEYS[other]}
        save={(key) => changeTaskbar({ [field]: key })}
      />
    </Row>
  );
}

const PACES = [
  { value: "0.7", label: "Slow" },
  { value: "1", label: "Normal" },
  { value: "1.5", label: "Fast" },
];

const TICKER = /^[A-Za-z0-9.^=-]{1,12}$/;

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger className="h-8 w-40 text-xs" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} className="text-xs">
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function StocksRows({ Row }: { Row: RowComponent }) {
  const [stocks, setStocks] = useState<Stocks | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = () => void taskbarApi.stocks().then(setStocks, () => undefined);
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, []);

  if (!stocks) return null;

  const save = (next: Stocks) => {
    setStocks(next);
    taskbarApi.setStocks(next).catch((err: unknown) => {
      setStocks(stocks);
      toast.error("The watchlist was not saved", { description: String(err) });
    });
  };

  const add = (e: FormEvent) => {
    e.preventDefault();
    const symbol = draft.trim().toUpperCase();
    if (!TICKER.test(symbol)) return setError("Use 1-12 letters, digits or . ^ = -");
    if (stocks.tickers.includes(symbol)) return setError(`${symbol} is already listed`);
    save({ ...stocks, tickers: [...stocks.tickers, symbol] });
    setDraft("");
    setError(null);
  };

  const remove = (symbol: string) =>
    save({ ...stocks, tickers: stocks.tickers.filter((t) => t !== symbol), pinnedTicker: stocks.pinnedTicker === symbol ? null : stocks.pinnedTicker });

  return (
    <>
      <Row title="Watchlist" description="Tickers in the Stocks tab.">
        <div className="flex flex-col items-end gap-2">
          <form onSubmit={add} className="flex gap-2">
            <Input value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Add ticker" aria-invalid={error !== null} placeholder="AAPL" className="h-8 w-28 text-xs" />
            <Button type="submit" size="sm">
              Add
            </Button>
          </form>
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <ul className="flex max-w-xs flex-wrap justify-end gap-1">
            {stocks.tickers.map((symbol) => (
              <li key={symbol} className="flex items-center gap-1 rounded-md bg-white/5 py-0.5 pl-2 text-xs">
                {symbol}
                <IconButton icon={X} label={`Remove ${symbol}`} variant="ghost" small onClick={() => remove(symbol)} />
              </li>
            ))}
          </ul>
        </div>
      </Row>
      <Row title="Pinned stock" description="">
        <Choice
          label="Pinned stock"
          value={stocks.pinnedTicker ?? "none"}
          options={[{ value: "none", label: "None" }, ...stocks.tickers.map((t) => ({ value: t, label: t }))]}
          onChange={(v) => save({ ...stocks, pinnedTicker: v === "none" ? null : v })}
        />
      </Row>
      <Row title="Chart range" description="">
        <Choice label="Chart range" value={stocks.quoteRange ?? "1d"} options={QUOTE_RANGES.map((r) => ({ value: r, label: r }))} onChange={(v) => save({ ...stocks, quoteRange: v })} />
      </Row>
    </>
  );
}

function HooksRow({ Row }: { Row: RowComponent }) {
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => taskbarApi.hooksInstalled().then(setInstalled, () => setInstalled(null)), []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const change = async (install: boolean) => {
    setBusy(true);
    setError(null);
    await taskbarApi.setHooks(install).catch((err: unknown) => setError(String(err)));
    await refresh();
    setBusy(false);
  };

  return (
    <Row
      title="Claude Code hooks"
      description={`${installed === null ? "Status unknown." : installed ? "Installed." : "Not installed."} This edits the Claude Code settings file; session tracking needs it.${error ? ` Failed: ${error}` : ""}`}
    >
      <Button size="sm" disabled={busy || installed === true} onClick={() => void change(true)}>
        Install
      </Button>
      <Button variant="outline" size="sm" disabled={busy || installed === false} onClick={() => void change(false)}>
        Remove
      </Button>
    </Row>
  );
}

function LimitsFileRow({ Row, value }: { Row: RowComponent; value: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const save = () => draft.trim() !== value && void changeTaskbar({ limitsFile: draft.trim() });
  return (
    <Row title="Extra limits file" description="A JSON file with your own limits, shown after the AI plans.">
      <Input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && save()}
        aria-label="Extra limits file"
        placeholder="C:\limits.json"
        className="h-8 w-64 text-xs"
      />
    </Row>
  );
}

export function TaskbarSettingsSection({ Row }: { Row: RowComponent }) {
  const state = useTaskbar();
  const [starting, setStarting] = useState(false);
  if (!state) return null;

  const { config: c, supported, running } = state;
  const enable = async (enabled: boolean) => {
    setStarting(true);
    await changeTaskbar({ enabled });
    setStarting(false);
  };
  const toggle = (title: string, description: string, checked: boolean, change: (on: boolean) => Parameters<typeof changeTaskbar>[0]) => (
    <Row key={title} title={title} description={description}>
      <Switch checked={checked} onCheckedChange={(on) => void changeTaskbar(change(on))} aria-label={title} />
    </Row>
  );

  const itemToggle = (item: TaskbarItem) => toggle(ITEM_LABELS[item][0], ITEM_LABELS[item][1], c.items.includes(item), (on) => ({ items: withItem(c.items, item, on) }));

  return (
    <>
      <Row
        title="Luna taskbar"
        description={supported ? "Replaces the Windows taskbar. Windows' own comes back when this is off, when Luna quits, and after a crash." : "Needs Windows 11."}
      >
        <Switch checked={c.enabled} disabled={!supported || starting} onCheckedChange={(on) => void enable(on)} aria-label="Luna taskbar" />
      </Row>
      {c.enabled && !running && !starting && (
        <Row title="The taskbar is not running" description="The Windows taskbar is shown instead.">
          <Button size="sm" onClick={() => void enable(true)}>
            Start
          </Button>
        </Row>
      )}
      {c.enabled && (
        <>
          {toggle("Hide while apps are open", "Point at the screen edge to show it. It always shows on an empty desktop.", c.hide === "always", (on) => ({ hide: on ? "always" : "never" }))}
          <Heading>Rings and items</Heading>
          {TASKBAR_ITEMS.filter((item) => !UTILITY_ITEMS.includes(item)).map(itemToggle)}
          <LimitsFileRow Row={Row} value={c.limitsFile} />
          <Heading>Utilities</Heading>
          {toggle("Recycle Bin", "Opens in Luna Files. Drop files on it to delete them, right-click to empty it. The one on the desktop hides while this is on.", c.bin, (bin) => ({ bin }))}
          {UTILITY_ITEMS.map(itemToggle)}
          {toggle("Converter", "Opens the converter. Drop files on it to convert them.", c.convert, (convert) => ({ convert }))}
          {toggle("Task manager", "Opens the System tab.", c.system, (system) => ({ system }))}
          {toggle("Luna Terminal", "Right-click for other shells. Drop a folder on it to open it there. Win+` opens it too.", c.terminal, (terminal) => ({ terminal }))}
          <Heading>Look</Heading>
          <Row title="Place" description="">
            <Choice label="Place" value={c.edge} options={[{ value: "bottom", label: "Bottom" }, { value: "top", label: "Top" }]} onChange={(edge) => void changeTaskbar({ edge })} />
          </Row>
          <Row title="Theme" description="">
            <Choice
              label="Theme"
              value={c.tone}
              options={[{ value: "system", label: "Same as Windows" }, { value: "dark", label: "Dark" }, { value: "light", label: "Light" }]}
              onChange={(tone) => void changeTaskbar({ tone })}
            />
          </Row>
          {toggle("Floating panels", "Off, the main panel grows out of the pill.", c.floating, (floating) => ({ floating }))}
          {toggle("On every screen", "", c.allScreens, (allScreens) => ({ allScreens }))}
          {c.allScreens && toggle("Only the apps of each screen", "", c.ownScreenApps, (ownScreenApps) => ({ ownScreenApps }))}
          {toggle("Less motion", "", c.calm, (calm) => ({ calm }))}
          <Row title="Animation speed" description="">
            <Choice label="Animation speed" value={PACES.find((p) => Number(p.value) === c.pace)?.value ?? "1"} options={PACES} onChange={(v) => void changeTaskbar({ pace: Number(v) })} />
          </Row>
          <Heading>Keys it takes over</Heading>
          {(Object.keys(KEY_LABELS) as (keyof typeof KEY_LABELS)[]).map((key) =>
            toggle(KEY_LABELS[key][0], KEY_LABELS[key][1], c.takeover[key], (on) => ({ takeover: { [key]: on } })),
          )}
          {c.takeover.capture && (
            <>
              <CaptureKey field="captureKey" title="Screenshot" description="Pick an area, a window or the whole screen. It is saved and copied." Row={Row} />
              <CaptureKey field="recordKey" title="Screen recording" description="The same pick, saved as a video. Press the key again to stop." Row={Row} />
              {toggle("Record the PC's sound", "", c.recordSound, (recordSound) => ({ recordSound }))}
              {toggle("Record the microphone", "", c.recordMic, (recordMic) => ({ recordMic }))}
            </>
          )}
          <Row title="Dictation" description="Hold the key, speak, then let go. The words are typed where you are.">
            <Choice
              label="Dictation"
              value={c.dictation}
              options={[{ value: "off", label: "Off" }, { value: "rightctrl", label: "Hold right Ctrl" }, { value: "rightalt", label: "Hold right Alt" }]}
              onChange={(dictation) => void changeTaskbar({ dictation })}
            />
          </Row>
          {toggle("Middle click closes a window", "Off, it opens a new one.", c.middleCloses, (middleCloses) => ({ middleCloses }))}
          <Heading>In the middle pill</Heading>
          {(Object.keys(PILL_LABELS) as (keyof typeof PILL_LABELS)[]).map((key) =>
            toggle(PILL_LABELS[key], key === "nova" ? "Turn on the status channel in Nova's settings as well." : "", c.pill[key], (on) => ({ pill: { [key]: on } })),
          )}
          <Heading>What it keeps</Heading>
          {toggle("Clipboard history", "Copies stay on this PC. Private copies from password managers are skipped.", c.clipboardHistory, (clipboardHistory) => ({ clipboardHistory }))}
          {toggle("Screenshots", "New screenshots land in the pill, ready to drag or draw on.", c.screenshots, (screenshots) => ({ screenshots }))}
          {toggle("Time per app", "Counted on this PC only.", c.screenTime, (screenTime) => ({ screenTime }))}
          {toggle("Hide money and mail", "", c.private, (hidden) => ({ private: hidden }))}
          {toggle("Sounds", "When Claude or Nova finishes, or needs you.", c.sounds, (sounds) => ({ sounds }))}
          <Heading>Downloads</Heading>
          {toggle("Downloads tidy-up", "The pill suggests a folder for each new file. Nothing moves until you press Move.", c.downloads, (downloads) => ({ downloads }))}
          {c.downloads && (
            <Row
              title="What it learned"
              description={`The folders you picked and the kinds of files it stopped suggesting. Moved files stay where they are.${c.downloadsSince ? ` Last forgotten ${new Date(c.downloadsSince).toLocaleString()}.` : ""}`}
            >
              <Button variant="outline" size="sm" onClick={() => void changeTaskbar({ downloadsSince: Date.now() })}>
                Forget
              </Button>
            </Row>
          )}
          <Heading>Stocks and Claude Code</Heading>
          <StocksRows Row={Row} />
          <HooksRow Row={Row} />
        </>
      )}
    </>
  );
}
