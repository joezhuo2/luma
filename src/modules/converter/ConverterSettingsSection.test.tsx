import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ConverterConfig, Preset, ToolStatus } from "./types";

const api = vi.hoisted(() => ({
  config: vi.fn(),
  setConfig: vi.fn(),
  presetsExport: vi.fn(),
  presetsImport: vi.fn(),
  restorePresets: vi.fn(),
  tools: vi.fn(),
  installTool: vi.fn(),
}));
const bar = vi.hoisted(() => ({ useTaskbar: vi.fn() }));
const undoToast = vi.hoisted(() => vi.fn<(title: string, onUndo: () => void) => void>());

vi.mock("./api", () => ({ converterApi: api }));
vi.mock("@/modules/taskbar/store", () => bar);
vi.mock("@/lib/app/undo", () => ({ undoToast }));

const { ConverterSettingsSection } = await import("./ConverterSettingsSection");

const preset = (name: string, extra: Partial<Preset> = {}): Preset => ({
  name, wheel: "modify", category: "any", format: "", max_size_mb: 0, max_dim: 0, scale_pct: 0, quality: 0,
  bitrate_kbps: 0, fps: 0, rotate: 0, volume_db: 0, normalize: false, trim_silence: false, mono: false, mute: false,
  strip_metadata: false, trim_start: 0, trim_end: 0, op: "", crop: "", grayscale: false, favicon: false, lossless: false,
  strip_gps: false, fade_s: 0, speed: 1, cut_start: 0, cut_len: 0, key: 0, args: "", ...extra,
});

const CONFIG: ConverterConfig = {
  selection_key: 0x45, clipboard_key: 0x56, close_delay_ms: 1500, sounds: true, copy_to_clipboard: false,
  output_mode: "next_to_original", output_folder: "", hardware_encoding: true, parallel_jobs: 4, replace_original: false,
  context_menu: false, whisper_model: "base",
  presets: [preset("Discord 10 MB", { category: "video", format: "mp4", max_size_mb: 10 }), preset("Web", { wheel: "convert", category: "image", format: "webp" })],
};

const TOOLS: ToolStatus[] = [
  { id: "ffmpeg", name: "ffmpeg", purpose: "Images, audio and video", licence: "GPL-3.0", page: "https://ffmpeg.org", found: true, path: "C:\\ffmpeg.exe", installable: true },
  { id: "ghostscript", name: "Ghostscript", purpose: "PDF compress", licence: "AGPL-3.0", page: "https://ghostscript.com", found: false, path: null, installable: true },
  { id: "rembg", name: "rembg", purpose: "No background", licence: "MIT", page: "https://github.com", found: false, path: null, installable: false },
];

function Row({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div data-row={title}>
      <p>{title}</p>
      <p>{description}</p>
      {children}
    </div>
  );
}

const row = (title: string) => document.querySelector(`[data-row="${title}"]`) as HTMLElement;
const saved = () => api.setConfig.mock.calls.at(-1)![0] as ConverterConfig;
const names = () => within(screen.getByRole("list", { name: "Presets" })).getAllByRole("listitem").map((li) => li.dataset.preset);

async function mount() {
  render(
    <TooltipProvider>
      <ConverterSettingsSection Row={Row} />
    </TooltipProvider>,
  );
  await screen.findByRole("list", { name: "Presets" });
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  bar.useTaskbar.mockReturnValue({ config: { enabled: true } });
  api.config.mockResolvedValue(structuredClone(CONFIG));
  api.setConfig.mockImplementation(async (c: ConverterConfig) => c);
  api.tools.mockResolvedValue(TOOLS);
  api.installTool.mockResolvedValue(undefined);
});

describe("ConverterSettingsSection options", () => {
  it("shows the saved options and saves a change", async () => {
    await mount();
    const sounds = within(row("Sounds")).getByRole("switch");
    expect(sounds).toBeChecked();
    expect(within(row("Hardware encoding")).getByRole("switch")).toBeChecked();
    expect(within(row("Replace original")).getByRole("switch")).not.toBeChecked();
    expect(within(row("Copy when done")).getByRole("switch")).not.toBeChecked();
    expect(within(row("Save to")).getByRole("button", { name: "Next to the original" })).toHaveAttribute("aria-pressed", "true");
    expect(row("Parallel files")).toHaveTextContent("4");
    expect(screen.getByText(/under Keyboard shortcuts/)).toBeInTheDocument();
    fireEvent.click(sounds);
    await waitFor(() => expect(api.setConfig).toHaveBeenCalled());
    expect(saved()).toEqual({ ...CONFIG, sounds: false });
  });

  it("saves Save to from its icon buttons", async () => {
    await mount();
    const folder = within(row("Save to")).getByRole("button", { name: "A folder" });
    expect(folder).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(folder);
    await waitFor(() => expect(saved().output_mode).toBe("folder"));
    expect(within(row("Save to")).getByRole("button", { name: "A folder" })).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps both of two changes made back to back", async () => {
    await mount();
    fireEvent.click(within(row("Sounds")).getByRole("switch"));
    fireEvent.click(within(row("Replace original")).getByRole("switch"));
    await waitFor(() => expect(api.setConfig).toHaveBeenCalledTimes(2));
    expect(saved()).toEqual({ ...CONFIG, sounds: false, replace_original: true });
  });

  it("shows a rejected save as text and puts the switch back", async () => {
    api.setConfig.mockRejectedValue("Could not save the setting: disk full");
    await mount();
    fireEvent.click(within(row("Explorer menu")).getByRole("switch"));
    expect(await screen.findByText("Could not save the setting: disk full")).toBeInTheDocument();
    expect(within(row("Explorer menu")).getByRole("switch")).not.toBeChecked();
  });
});

describe("ConverterSettingsSection presets", () => {
  it("moves, deletes and restores presets", async () => {
    api.restorePresets.mockResolvedValue([preset("Discord 10 MB")]);
    await mount();
    expect(names()).toEqual(["Discord 10 MB", "Web"]);
    fireEvent.click(screen.getByRole("button", { name: "Move Web up" }));
    await waitFor(() => expect(names()).toEqual(["Web", "Discord 10 MB"]));
    expect(saved().presets.map((p) => p.name)).toEqual(["Web", "Discord 10 MB"]);
    fireEvent.click(screen.getByRole("button", { name: "Move Web down" }));
    await waitFor(() => expect(names()).toEqual(["Discord 10 MB", "Web"]));
    fireEvent.click(screen.getByRole("button", { name: "Delete Web" }));
    await waitFor(() => expect(names()).toEqual(["Discord 10 MB"]));
    expect(saved().presets).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Restore default presets" }));
    fireEvent.click(screen.getByRole("button", { name: "Replace presets" }));
    await waitFor(() => expect(api.restorePresets).toHaveBeenCalled());
  });

  it("puts a deleted preset back in its place from the Undo toast", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Delete Discord 10 MB" }));
    await waitFor(() => expect(undoToast).toHaveBeenCalledWith("Deleted Discord 10 MB", expect.any(Function)));
    expect(saved().presets.map((p) => p.name)).toEqual(["Web"]);
    act(() => undoToast.mock.calls[0][1]());
    await waitFor(() => expect(names()).toEqual(["Discord 10 MB", "Web"]));
    expect(saved().presets).toEqual(CONFIG.presets);
  });

  it("adds a preset through the editor, with a quick key", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Add preset" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Name" }), { target: { value: "Tiny" } });
    const key = within(dialog).getByRole("button", { name: "Quick key: none" });
    fireEvent.click(key);
    expect(key).toHaveAccessibleName("Quick key: press a key");
    fireEvent.keyDown(key, { key: "Shift", code: "ShiftLeft" });
    fireEvent.keyDown(key, { key: "q", code: "KeyQ" });
    expect(key).toHaveTextContent("Q");
    expect(key).toHaveAccessibleName("Quick key: Q");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(saved().presets.at(-1)).toMatchObject({ name: "Tiny", key: 0x51, wheel: "modify", speed: 1 });
    expect(names()).toEqual(["Discord 10 MB", "Web", "Tiny"]);
  });

  it("sets Kind, Rotate and Crop from icon buttons", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Edit Web" }));
    const dialog = await screen.findByRole("dialog");
    const kind = within(dialog).getByRole("group", { name: "Kind" });
    expect(within(kind).getByRole("button", { name: "Convert" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(kind).getByRole("button", { name: "Edit" }));
    expect(within(kind).getByRole("button", { name: "Edit" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(within(dialog).getByRole("group", { name: "Rotate" })).getByRole("button", { name: "Rotate 90°" }));
    fireEvent.click(within(within(dialog).getByRole("group", { name: "Crop" })).getByRole("button", { name: "Crop 16:9" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(saved().presets[1]).toMatchObject({ wheel: "modify", rotate: 90, crop: "16:9" });
  });

  it("warns, without blocking, when the quick key is used by another preset", async () => {
    api.config.mockResolvedValue({ ...structuredClone(CONFIG), presets: [preset("Taken", { key: 0x51 }), preset("Web", { wheel: "convert" })] });
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Edit Web" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByText(/Also used by/)).toBeNull();
    const key = within(dialog).getByRole("button", { name: /^Quick key:/ });
    fireEvent.click(key);
    fireEvent.keyDown(key, { key: "q", code: "KeyQ" });
    expect(within(dialog).getByText("Also used by Taken")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(saved().presets[1].key).toBe(0x51);
  });

  it("edits a preset and keeps the editor open with the rejection message", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Edit Web" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("textbox", { name: "Name" })).toHaveValue("Web");
    fireEvent.click(within(dialog).getByRole("switch", { name: "Grayscale" }));
    api.setConfig.mockRejectedValueOnce("Preset 2: ffmpeg arguments can't add inputs (-i)");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Preset 2: ffmpeg arguments can't add inputs (-i)")).toBeInTheDocument();
    expect(saved().presets[1]).toMatchObject({ name: "Web", grayscale: true });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows the message of a rejected import", async () => {
    api.presetsImport.mockRejectedValue('Preset 1: unknown field "exe"');
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Import presets" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Preset JSON" }), { target: { value: '[{"name":"x","exe":"cmd"}]' } });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(await screen.findByText('Preset 1: unknown field "exe"')).toBeInTheDocument();
    expect(api.presetsImport).toHaveBeenCalledWith('[{"name":"x","exe":"cmd"}]');
  });

  it("lists the presets an import returns", async () => {
    api.presetsImport.mockResolvedValue([...CONFIG.presets, preset("Shared")]);
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Import presets" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Preset JSON" }), { target: { value: '[{"name":"Shared"}]' } });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(names()).toEqual(["Discord 10 MB", "Web", "Shared"]));
    expect(screen.getByText("Imported 1 preset.")).toBeInTheDocument();
  });

  it("copies the exported presets", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    api.presetsExport.mockResolvedValue('[{"name":"Web"}]');
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Copy presets as JSON" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('[{"name":"Web"}]'));
  });
});

describe("ConverterSettingsSection tools", () => {
  it("shows found and missing tools, and installs a missing one", async () => {
    let finish = () => undefined as void;
    api.installTool.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    await mount();
    await screen.findByText(/C:\\ffmpeg\.exe/);
    expect(row("Ghostscript")).toHaveTextContent("Not found");
    expect(within(row("ffmpeg")).queryByRole("button", { name: /Install/ })).toBeNull();
    expect(within(row("rembg")).queryByRole("button", { name: /Install/ })).toBeNull();
    fireEvent.click(within(row("Ghostscript")).getByRole("button", { name: "Install Ghostscript" }));
    expect(api.installTool).toHaveBeenCalledWith("ghostscript");
    await waitFor(() => expect(within(row("Ghostscript")).getByRole("button", { name: "Installing Ghostscript" })).toBeDisabled());
    api.tools.mockResolvedValue(TOOLS.map((t) => (t.id === "ghostscript" ? { ...t, found: true, path: "C:\\gs.exe" } : t)));
    finish();
    expect(await screen.findByText(/C:\\gs\.exe/)).toBeInTheDocument();
  });

  it("shows a failed install as text", async () => {
    api.installTool.mockRejectedValue("winget is not installed");
    await mount();
    fireEvent.click(await within(row("Ghostscript")).findByRole("button", { name: "Install Ghostscript" }));
    expect(await screen.findByText("winget is not installed")).toBeInTheDocument();
  });
});

describe("ConverterSettingsSection without the taskbar", () => {
  const note = /Turn on the taskbar to use these\./;

  it("disables the Explorer menu and quick keys while the taskbar is off", async () => {
    bar.useTaskbar.mockReturnValue({ config: { enabled: false } });
    await mount();
    await waitFor(() => expect(within(row("Explorer menu")).getByRole("switch")).toBeDisabled());
    expect(row("Explorer menu")).toHaveTextContent(note);
    fireEvent.click(screen.getByRole("button", { name: "Edit Web" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: /^Quick key:/ })).toBeDisabled();
    expect(within(dialog).getByText(note)).toBeInTheDocument();
  });

  it("enables them with the taskbar on", async () => {
    await mount();
    await waitFor(() => expect(within(row("Explorer menu")).getByRole("switch")).toBeEnabled());
    expect(screen.queryByText(note)).toBeNull();
  });
});
