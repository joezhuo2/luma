import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Plus, Settings } from "lucide-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HEADER_ACTIONS_KEY, headerActions } from "@/lib/settings/headerActions";
import { HeaderActions } from "./HeaderActions";

const add = vi.fn();
const edit = vi.fn();
const show = (section = "engine") =>
  render(
    <TooltipProvider>
      <HeaderActions section={section} actions={[{ id: "edit", icon: Settings, label: "Edit", onSelect: edit }, { id: "add", icon: Plus, label: "Add", primary: true, onSelect: add }]} />
    </TooltipProvider>,
  );
const openMenu = () => fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });

beforeEach(() => {
  localStorage.clear();
  headerActions._reset();
  vi.clearAllMocks();
});

describe("HeaderActions", () => {
  it("shows every action by default", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(add).toHaveBeenCalledOnce();
    expect(edit).toHaveBeenCalledOnce();
  });

  it("moves a hidden action to the menu, where it still works", () => {
    show();
    openMenu();
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Edit" }));
    expect(JSON.parse(localStorage.getItem(HEADER_ACTIONS_KEY)!)).toEqual({ engine: ["edit"] });
    expect(document.querySelector('[data-header-action="engine.edit"]')).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    expect(edit).toHaveBeenCalledWith(document.querySelector('[data-header-more="engine"]'));
  });

  it("gives every main action the filled look, first when asked", () => {
    render(
      <TooltipProvider>
        <HeaderActions section="horizon" primaryFirst actions={[{ id: "edit", icon: Settings, label: "Edit", onSelect: edit }, { id: "add", icon: Plus, label: "Add", primary: true, onSelect: add }]} />
      </TooltipProvider>,
    );
    const [first, second] = screen.getAllByRole("button");
    expect(first).toHaveTextContent("Add");
    expect(first).toHaveClass("bg-primary", "text-primary-foreground", "px-3", "h-8");
    expect(second).toHaveAccessibleName("Edit");
  });

  it("keeps the choice per section and survives broken data", () => {
    headerActions.setShown("engine", "edit", false);
    show("horizon");
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    localStorage.setItem(HEADER_ACTIONS_KEY, "{broken");
    act(() => headerActions._reset());
    expect(headerActions.hidden("engine")).toEqual([]);
  });
});
