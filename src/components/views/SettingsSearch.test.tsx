import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { appUi } from "@/lib/app/appUi";
import { KEYMAP_GROUP_SECTIONS, SETTINGS_SECTIONS } from "@/lib/settings/settingsSections";

vi.mock("@/lib/native/platform", async (orig) => ({ ...(await orig<object>()), isDesktop: () => false }));
vi.mock("@/hooks/useGlobalHotkey", () => ({ useGlobalHotkeys: () => ({ statuses: null }) }));
vi.mock("@/hooks/useVault", () => ({
  useVaultStatus: () => ({ data: null }),
  useVaultNotes: () => ({ data: undefined, isLoading: false, error: null }),
  usePickVault: () => ({ mutate: () => {}, isPending: false }),
}));
vi.mock("@/hooks/useMail", () => ({
  useMailStatus: () => ({ data: null }),
  useSaveMailAi: () => ({ mutate: () => {}, isPending: false }),
  useSaveMailCache: () => ({ mutate: () => {}, isPending: false }),
}));
vi.mock("@/lib/ai/ai", async (orig) => ({
  ...(await orig<object>()),
  useAiStatus: () => ({ data: null }),
  AI_PLANS: ["claude", "codex", "gemini"],
  useAiPlans: () => ({ data: undefined }),
  useAccountAction: () => ({ mutate: () => undefined, isPending: false }),
  useSaveAiConfig: () => ({ mutate: () => {}, isPending: false }),
  useAgentSkills: () => ({ data: undefined }),
  useUpdateSkills: () => ({ mutate: () => {}, isPending: false }),
}));

const { default: SettingsPage } = await import("./SettingsPage");

const section = (id: string) => document.querySelector(`[data-settings-section="${id}"]`) as HTMLElement;
const category = (name: string) => within(document.getElementById("settings-nav-keymap")!).getByRole("button", { name });
const anchors = (id: string) => section(id).querySelectorAll("[data-settings-anchor]");
const navButton = (options: { name: string }) =>
  within(screen.getByRole("navigation", { name: "Settings sections" })).getByRole("button", options);

beforeEach(() => localStorage.clear());

describe("Settings search", () => {
  it("shows every matching section while searching and returns to the active one", () => {
    render(<SettingsPage />, { wrapper: TooltipProvider });
    expect(section("performance").hidden).toBe(true);

    fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), { target: { value: "performance mode" } });
    expect(section("performance").hidden).toBe(false);
    expect(section("atmosphere").hidden).toBe(true);
    // The Portal's only setting was its theme, which is gone.
    expect(section("portal")).toBeNull();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    expect(section("performance").hidden).toBe(true);
    expect(section("shortcuts").hidden).toBe(false);
  });

  it("matches text inside a section, not just its title", () => {
    render(<SettingsPage />, { wrapper: TooltipProvider });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "weather effects" } });
    expect(section("atmosphere").hidden).toBe(false);
    expect(section("performance").hidden).toBe(true);
  });

  it("still finds the Portal's unload delay under Performance", () => {
    render(<SettingsPage />, { wrapper: TooltipProvider });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "portal" } });
    expect(section("performance").hidden).toBe(false);
  });

  it("says so when nothing matches", () => {
    render(<SettingsPage />, { wrapper: TooltipProvider });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzzz-nothing" } });
    expect(screen.getByText(/No settings match/)).toBeInTheDocument();
  });
});

describe("Jumping to a section from the command palette", () => {
  it("lists every web section the page renders", () => {
    render(<SettingsPage />, { wrapper: TooltipProvider });
    for (const entry of SETTINGS_SECTIONS.filter((e) => !e.desktopOnly)) {
      expect(section(entry.id), entry.id).not.toBeNull();
    }
  });

  it("clears the search, activates the section and flashes it", () => {
    vi.useFakeTimers();
    try {
      render(<SettingsPage />, { wrapper: TooltipProvider });
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "weather effects" } });
      expect(section("performance").hidden).toBe(true);

      act(() => appUi.setSettingsSection("performance"));
      expect(screen.getByRole("searchbox")).toHaveValue("");
      expect(section("performance").hidden).toBe(false);
      expect(section("shortcuts").hidden).toBe(true);
      expect(navButton({ name: "Performance" })).toHaveAttribute("aria-current", "page");
      expect(section("performance").hasAttribute("data-flash")).toBe(true);
      expect(localStorage.getItem("luna-settings-section")).toBe("performance");
      expect(appUi.getState().settingsSection).toBeNull();

      act(() => vi.advanceTimersByTime(2000));
      expect(section("performance").hasAttribute("data-flash")).toBe(false);
    } finally {
      vi.useRealTimers();
      appUi.reset();
    }
  });

  it("opens an in-app shortcut category with its parent expanded", () => {
    try {
      render(<SettingsPage />, { wrapper: TooltipProvider });
      for (const entry of KEYMAP_GROUP_SECTIONS) {
        const [id, anchor] = entry.id.split("#");
        expect(section(id).querySelector(`[data-settings-anchor="${anchor}"]`), entry.id).not.toBeNull();
      }

      act(() => appUi.setSettingsSection("keymap#observatory"));
      expect(section("keymap").hidden).toBe(false);
      expect(navButton({ name: "In-app shortcuts sub sections" })).toHaveAttribute("aria-expanded", "true");
      expect(category("The Observatory")).toHaveAttribute("aria-current", "page");
      expect(anchors("keymap")).toHaveLength(1);
      expect(appUi.getState().settingsSection).toBeNull();
    } finally {
      appUi.reset();
    }
  });
});

describe("Settings navbar", () => {
  it("shows only the chosen section", () => {
    render(<SettingsPage />, { wrapper: TooltipProvider });
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toBeInTheDocument();
    expect(section("shortcuts").hidden).toBe(false);
    expect(section("theme").hidden).toBe(true);

    fireEvent.click(navButton({ name: "Appearance" }));
    expect(section("theme").hidden).toBe(false);
    expect(section("shortcuts").hidden).toBe(true);
    expect(navButton({ name: "Appearance" })).toHaveAttribute("aria-current", "page");
  }, 40_000);

  it("expands In-app shortcuts into its categories and narrows to the chosen one", () => {
    render(<SettingsPage />, { wrapper: TooltipProvider });
    const toggle = navButton({ name: "In-app shortcuts sub sections" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById("settings-nav-keymap")).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(section("shortcuts").hidden).toBe(false);
    for (const entry of KEYMAP_GROUP_SECTIONS) {
      expect(category(entry.title.split("→ ")[1])).toBeInTheDocument();
    }

    fireEvent.click(category("The Engine"));
    expect(section("keymap").hidden).toBe(false);
    expect(section("shortcuts").hidden).toBe(true);
    expect(anchors("keymap")).toHaveLength(1);
    expect(section("keymap").querySelector('[data-settings-anchor="engine"]')).not.toBeNull();

    fireEvent.click(navButton({ name: "In-app shortcuts" }));
    expect(anchors("keymap").length).toBeGreaterThan(1);
  }, 40_000);
});
