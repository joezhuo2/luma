import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { KEYMAP, bindingFor, setBinding } from "@/lib/settings/keymap";
import { look } from "@/lib/settings/look";
import { perfSettings } from "@/lib/settings/perfSettings";
import { AppearanceSettings } from "./AppearanceSettings";
import { DataSettings } from "./DataSettings";
import { KeymapSettings } from "./KeymapSettings";

const show = (ui: React.ReactNode) => render(<TooltipProvider>{ui}</TooltipProvider>);
const rowOf = (title: string) => screen.getByText(title).parentElement!.parentElement!;

beforeEach(() => {
  localStorage.clear();
  act(() => {
    KEYMAP.forEach((a) => setBinding(a.id, null));
    look._reset();
    perfSettings.setSwitch("reduceTransitions", false);
  });
});

describe("In-app shortcuts", () => {
  const press = (title: string, key: object) => {
    fireEvent.click(within(rowOf(title)).getAllByRole("button")[0]);
    fireEvent.keyDown(window, key);
  };

  it("asks before taking a key another action uses", () => {
    show(<KeymapSettings />);
    press("New task", { code: "KeyC" });
    expect(bindingFor("engine.newTask")).toBe("KeyN");
    expect(screen.getByText(/C is already used by “Edit categories”/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Use it here" }));
    expect(bindingFor("engine.newTask")).toBe("KeyC");
    expect(bindingFor("engine.editCategories")).toBe("");
    expect(within(rowOf("Edit categories")).getByRole("button", { name: "Not set" })).toBeInTheDocument();
    fireEvent.click(within(rowOf("Edit categories")).getByRole("button", { name: "Reset" }));
    expect(bindingFor("engine.editCategories")).toBe("KeyC");
  });

  it("refuses a bare key where it would block typing", () => {
    show(<KeymapSettings />);
    press("Save the note you are editing", { code: "KeyP" });
    expect(bindingFor("archive.saveNote")).toBe("Ctrl+KeyS");
    expect(screen.getByText(/would block typing here/)).toBeInTheDocument();
    press("Save the note you are editing", { code: "KeyP", ctrlKey: true });
    expect(bindingFor("archive.saveNote")).toBe("Ctrl+KeyP");
  });

  it.each(["Enter", "Space", "Tab"])("refuses a bare %s, which buttons need", (code) => {
    show(<KeymapSettings />);
    press("Next page", { code });
    expect(bindingFor("general.nextPage")).toBe("KeyJ");
    expect(screen.getByText(/needed to use buttons/)).toBeInTheDocument();
  });

  it("refuses keys of the global hotkeys and of editing, with the hotkeys off while recording", () => {
    const pause = vi.fn(() => Promise.resolve());
    show(<KeymapSettings globals={{ toggle: { accelerator: "Alt+Space" } }} pause={pause} />);
    press("Next page", { code: "Space", altKey: true });
    expect(screen.getByText(/already used by “Show \/ hide Luna”/)).toBeInTheDocument();
    expect(pause.mock.calls).toEqual([[true], [false]]);
    press("Next page", { code: "KeyC", ctrlKey: true });
    expect(screen.getByText(/already used by “Copy”/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Use it here" })).toBeNull();
    expect(bindingFor("general.nextPage")).toBe("KeyJ");
  });
});

describe("Appearance", () => {
  const corners = () => within(screen.getByLabelText("Card corners")).getByRole("slider");

  it("offers a reset only for what was changed", () => {
    show(<AppearanceSettings />);
    expect(corners()).toHaveAttribute("aria-valuenow", "12");
    fireEvent.keyDown(corners(), { key: "ArrowRight" });
    expect(look.getState().app.radius).toBe(13);
    fireEvent.click(screen.getByRole("button", { name: "Card corners: back to default" }));
    expect(look.getState().app.radius).toBe(12);
  });

  it("changes one chart colour and resets the whole colour theme", () => {
    show(<AppearanceSettings />);
    expect(screen.getByRole("combobox", { name: "Colour theme" })).toHaveTextContent("Luna");
    act(() => look.set(null, { palette: ["#111111", "#222222", "#333333", "#444444", "#555555", "#666666", "#777777", "#888888"] }));
    expect(screen.getByRole("combobox", { name: "Colour theme" })).toHaveTextContent("Custom");
    fireEvent.click(screen.getByRole("button", { name: "Colour theme: back to default" }));
    expect(look.getState().app.palette).toBeNull();
  });

  it("says so when a font is not installed, and keeps the old one", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ font: "", measureText: () => ({ width: 10 }) } as unknown as RenderingContext);
    act(() => look.set(null, { font: "Aptos" }));
    show(<AppearanceSettings />);
    const field = screen.getByRole("textbox", { name: "Font name" });
    expect(field).toHaveValue("Aptos");
    fireEvent.change(field, { target: { value: "Nope Sans" } });
    fireEvent.blur(field);
    expect(screen.getByRole("alert")).toHaveTextContent("Nope Sans is not installed");
    expect(look.getState().app.font).toBe("Aptos");
  });

  it("shows the reduced transitions switch as animation off", () => {
    act(() => perfSettings.setSwitch("reduceTransitions", true));
    show(<AppearanceSettings />);
    expect(screen.getByRole("combobox", { name: "Animation speed" })).toHaveTextContent("Off");
    fireEvent.click(screen.getByRole("button", { name: "Animation speed: back to default" }));
    expect(perfSettings.getState().reduceTransitions).toBe(false);
  });
});

describe("Data", () => {
  const pick = (text: string) => {
    const file = new File([text], "s.json");
    Object.defineProperty(file, "text", { value: () => Promise.resolve(text) });
    fireEvent.change(screen.getByLabelText("Settings file"), { target: { files: [file] } });
  };

  it("lists the changes before it imports", async () => {
    const reload = vi.fn();
    show(<DataSettings reload={reload} />);
    pick(JSON.stringify({ app: "luna", kind: "settings", version: 1, settings: { "luna-nav": "[]" } }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Nav")).toBeInTheDocument();
    expect(localStorage.getItem("luna-nav")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(localStorage.getItem("luna-nav")).toBe("[]");
  });
});
