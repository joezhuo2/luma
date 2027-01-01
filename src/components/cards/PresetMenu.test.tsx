import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { PresetSettings } from "@/components/views/settings/PresetSettings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useLayoutPresets } from "@/hooks/useLayoutPresets";
import { cardLayouts } from "@/lib/cards/cardLayout";
import { cardPins } from "@/lib/cards/cardPins";
import { presetKeyId, setBinding } from "@/lib/settings/keymap";
import { presets } from "@/lib/cards/presets";
import { PresetMenu } from "./PresetMenu";

const at = (x: number) => ({ cards: { clock: { x, y: 0, w: 1, h: 1 } }, hidden: [], settings: {} });
const x = () => cardLayouts.get("home").cards.clock?.x;
const openMenu = () => fireEvent.keyDown(screen.getByRole("button", { name: "Layout presets" }), { key: "Enter" });
const names = () => presets.getState().presets.map((p) => p.name);

beforeEach(() => {
  localStorage.clear();
  cardLayouts._reset();
  cardPins._reset();
  presets._reset();
  Element.prototype.scrollIntoView ??= vi.fn();
});

const show = (node: React.ReactNode) => render(<TooltipProvider>{node}</TooltipProvider>);

it("saves the first preset under a suggested name", async () => {
  show(<PresetMenu />);
  openMenu();
  fireEvent.click(await screen.findByRole("menuitem", { name: "Save this layout as…" }));
  fireEvent.click(await screen.findByRole("button", { name: "Trading" }));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(names()).toEqual(["Trading"]);
});

it("marks the active preset and offers Update and Go back only after a change", async () => {
  cardLayouts.set("home", at(0));
  presets.saveAs("School");
  show(<PresetMenu />);
  openMenu();
  expect(await screen.findByRole("menuitemcheckbox", { name: "School" })).toHaveAttribute("aria-checked", "true");
  expect(screen.queryByText(/differs/)).toBeNull();
  act(() => cardLayouts.set("home", at(2)));
  expect(screen.getByText("Your layout differs from the saved “School”")).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Update" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("menuitem", { name: "Go back" }));
  expect(x()).toBe(0);
});

it("switches with a preset's own key and with next preset", () => {
  function Keys() {
    useLayoutPresets();
    return null;
  }
  cardLayouts.set("home", at(0));
  presets.saveAs("School");
  cardLayouts.set("home", at(2));
  presets.saveAs("Trading");
  setBinding(presetKeyId(presets.getState().presets[0].id), "Alt+Digit1");
  show(<Keys />);
  fireEvent.keyDown(document.body, { code: "Digit1", altKey: true });
  expect(x()).toBe(0);
  fireEvent.keyDown(document.body, { code: "KeyL", shiftKey: true });
  expect(x()).toBe(2);
  document.body.classList.add("home-dragging");
  fireEvent.keyDown(document.body, { code: "KeyL", shiftKey: true });
  document.body.classList.remove("home-dragging");
  expect(x()).toBe(2);
});

it("renames, reorders, schedules and deletes in Settings", () => {
  presets.saveAs("School");
  presets.saveAs("Weekend");
  show(<PresetSettings />);
  const name = screen.getByRole("textbox", { name: "Name of School" });
  name.focus();
  fireEvent.change(name, { target: { value: "Class" } });
  fireEvent.keyDown(name, { key: "Enter" });
  expect(names()).toEqual(["Class", "Weekend"]);
  fireEvent.click(screen.getByRole("button", { name: "Move Class down" }));
  expect(names()).toEqual(["Weekend", "Class"]);
  fireEvent.click(screen.getByRole("button", { name: "Class options" }));
  fireEvent.click(screen.getByRole("switch", { name: "Switch to Class by time" }));
  fireEvent.click(screen.getByRole("button", { name: "Monday" }));
  expect(presets.getState().presets[1].schedule).toMatchObject({ on: true, days: [2, 3, 4, 5], from: "09:00", to: "17:00" });
  fireEvent.click(screen.getByRole("button", { name: "Delete Weekend" }));
  expect(names()).toEqual(["Class"]);
});
