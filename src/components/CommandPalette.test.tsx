import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Task } from "@/contexts/AppContext";
import { appUi } from "@/lib/app/appUi";
import { installedModules } from "@/lib/settings/installedModules";
import { fun } from "@/lib/portal/funStore";
import { KEYMAP, KEYMAP_CATEGORY_LABELS } from "@/lib/settings/keymap";
import { recordRecent, setRecentsOwner } from "@/lib/items/recents";
import { ACTIVE_KEY } from "@/lib/harness/store";
import type { ChatMessage, ChatMeta } from "@/lib/harness/types";

let tasks: Task[] = [];
let transactions: unknown[] = [];
const addTransaction = vi.fn();

vi.mock("@/contexts/AppContext", () => ({
  useAppActions: () => ({ updateTask: vi.fn(), rescheduleTasks: vi.fn(), addTransaction }),
  useTasks: () => tasks,
  useTransactions: () => transactions,
  useTaskCategories: () => [{ id: "c1", name: "Work", color: "hsl(0 0% 50%)" }],
  useFinancialCategories: () => [{ id: "f1", name: "Dining", color: "hsl(0 0% 50%)" }],
}));
vi.mock("@/hooks/useFinance", () => ({
  useFinance: () => ({ accounts: [], recurring: [], rules: [{ id: "r1", keyword: "lunch", categoryId: "f1" }], goals: [], skips: [] }),
}));
vi.mock("@/hooks/useVault", () => ({ useVaultNotes: () => ({ data: undefined }) }));
vi.mock("@/hooks/usePortal", () => ({ usePortalOcclusion: () => {} }));
vi.mock("@/hooks/useTrades", () => ({ useTrades: () => ({ data: undefined }) }));
let mailItems: unknown[] = [];
vi.mock("@/hooks/useMail", () => ({
  useMailStatus: () => ({ data: { accounts: [] } }),
  useMailDigest: () => ({ data: { items: mailItems } }),
}));
vi.mock("@/lib/native/platform", async (orig) => ({ ...(await orig<object>()), isDesktop: () => false }));
let calendarEvents: unknown[] = [];
vi.mock("@/hooks/useGoogleCalendar", () => ({
  calendarWasConnected: () => true,
  useCalendarStatus: () => ({ data: { connected: true }, isLoading: false }),
  useCalendarEvents: () => ({ data: { events: calendarEvents }, isLoading: false }),
}));

let nebulaChats: ChatMeta[] = [];
let nebulaMessages: Record<string, ChatMessage[]> = {};
vi.mock("@/hooks/useHarness", () => ({
  useNebulaSearchIndex: () => ({
    chats: nebulaChats,
    projects: [{ id: "p1", name: "luna", path: "C:/code/luna", createdAt: 0 }],
    messagesOf: (id: string) => nebulaMessages[id],
  }),
}));

const { default: CommandPalette } = await import("./CommandPalette");

const task = (over: Partial<Task>): Task => ({
  id: "t",
  name: "Task",
  startDate: "2026-10-09",
  startTime: "09:00",
  endDate: "2026-10-09",
  endTime: "10:00",
  priority: "medium",
  categoryId: "c1",
  completed: false,
  ...over,
});

const onNavigate = vi.fn();
const onClose = vi.fn();
const renderPalette = () => render(<CommandPalette open onClose={onClose} onNavigate={onNavigate} />);

beforeEach(() => {
  // cmdk scrolls the selected item into view and watches its list's size; jsdom has neither.
  Element.prototype.scrollIntoView = vi.fn();
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  localStorage.clear();
  installedModules._reset();
  setRecentsOwner("user-1");
  onNavigate.mockClear();
  onClose.mockClear();
  tasks = [];
  transactions = [];
  addTransaction.mockClear();
});

afterEach(() => {
  appUi.reset();
  setRecentsOwner(null);
});

describe("Command palette recents", () => {
  it("lists recent tasks, notes and events when the query is empty, newest first", () => {
    tasks = [task({ id: "t1", name: "Write report" })];
    recordRecent({ kind: "task", id: "t1", title: "Write report" }, 1);
    recordRecent({ kind: "note", id: "Projects/Plan.md", title: "Plan" }, 2);
    recordRecent({ kind: "event", id: "e1", title: "Standup", calendarId: "primary", date: "2026-10-09" }, 3);
    renderPalette();

    const group = screen.getByText("Recent").closest("[cmdk-group]") as HTMLElement;
    const rows = [...group.querySelectorAll("[cmdk-item]")].map((el) => el.querySelector("p")?.textContent);
    expect(rows).toEqual(["Standup", "Plan", "Write report"]);
  });

  it("leaves out deleted tasks and shows a renamed task's current name", () => {
    tasks = [task({ id: "t1", name: "Renamed" })];
    recordRecent({ kind: "task", id: "t1", title: "Old name" });
    recordRecent({ kind: "task", id: "gone", title: "Deleted task" });
    renderPalette();
    expect(screen.getByText("Renamed")).toBeInTheDocument();
    expect(screen.queryByText("Old name")).toBeNull();
    expect(screen.queryByText("Deleted task")).toBeNull();
  });

  it("hides the group once something is typed", () => {
    recordRecent({ kind: "note", id: "Plan.md", title: "Plan" });
    renderPalette();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "zz" } });
    expect(screen.queryByText("Recent")).toBeNull();
  });

  it("reopens a task's edit form, a note in The Archive and an event in The Horizon", () => {
    const t1 = task({ id: "t1", name: "Write report" });
    tasks = [t1];
    recordRecent({ kind: "task", id: "t1", title: "Write report" });
    const { unmount } = renderPalette();
    fireEvent.click(screen.getByText("Write report"));
    expect(appUi.getState().editingTask).toBe(t1);
    expect(appUi.getState().showTaskForm).toBe(true);
    unmount();

    recordRecent({ kind: "note", id: "Plan.md", title: "Plan" });
    const second = renderPalette();
    fireEvent.click(screen.getByText("Plan"));
    expect(appUi.getState().selectedNotePath).toBe("Plan.md");
    expect(onNavigate).toHaveBeenLastCalledWith("archive");
    second.unmount();

    recordRecent({ kind: "event", id: "e1", title: "Standup", calendarId: "work", date: "2026-10-12" });
    renderPalette();
    fireEvent.click(screen.getByText("Standup"));
    expect(appUi.getState().openEvent).toEqual({ id: "e1", calendarId: "work", date: "2026-10-12" });
    expect(onNavigate).toHaveBeenLastCalledWith("calendar");
  });
});

describe("Command palette Settings sections", () => {
  it("are not listed until something is typed", () => {
    renderPalette();
    expect(screen.queryByText("Settings → Notifications")).toBeNull();
  });

  it("match a section by its settings, not only its title", () => {
    renderPalette();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "do not disturb" } });
    expect(screen.getByText("Settings → Notifications")).toBeInTheDocument();
    expect(screen.queryByText("Settings → Performance")).toBeNull();
  });

  it("leaves out desktop-only sections on the web", () => {
    renderPalette();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "launch at login" } });
    expect(screen.queryByText("Settings → Startup")).toBeNull();
  });

  it("jump to the section on Settings", () => {
    renderPalette();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "aurora" } });
    fireEvent.click(screen.getByText("Settings → The Atmosphere"));
    expect(appUi.getState().settingsSection).toBe("atmosphere");
    expect(onNavigate).toHaveBeenCalledWith("settings");
    expect(onClose).toHaveBeenCalled();
  });

  it("jump to a module's in-app shortcut group by '<module> hotkey', only when the module is named", () => {
    renderPalette();
    for (const query of ["observatory hotkey", "observatory shortcuts", "observatory keybinds"]) {
      fireEvent.change(screen.getByRole("combobox"), { target: { value: query } });
      expect(screen.getByText("Settings → In-app shortcuts → The Observatory"), query).toBeInTheDocument();
    }
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "calendar hotkeys" } });
    expect(screen.getByText("Settings → In-app shortcuts → The Horizon")).toBeInTheDocument();
    expect(screen.queryByText("Settings → In-app shortcuts → The Observatory")).toBeNull();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "hotkey" } });
    expect(screen.queryByText(/Settings → In-app shortcuts → /)).toBeNull();

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "observatory hotkey" } });
    fireEvent.click(screen.getByText("Settings → In-app shortcuts → The Observatory"));
    expect(appUi.getState().settingsSection).toBe("keymap#observatory");
    expect(onNavigate).toHaveBeenCalledWith("settings");
  });
});

describe("Command palette free-slot finder", () => {
  afterEach(() => {
    vi.useRealTimers();
    calendarEvents = [];
  });

  it("finds the next free block around events and opens the Horizon form on it", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 9, 5, 8, 0));
    calendarEvents = [
      {
        id: "e1",
        allDay: false,
        startDate: "2026-10-05",
        startTime: "09:00",
        endDate: "2026-10-05",
        endTime: "12:00",
      },
    ];
    renderPalette();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "next 2h" } });
    fireEvent.click(screen.getByText("Next free 2h: Today, 12:00–14:00"));
    expect(appUi.getState().newEventSlot).toEqual({ date: "2026-10-05", start: "12:00", end: "14:00" });
    expect(appUi.getState().showEventForm).toBe(true);
    expect(onNavigate).toHaveBeenCalledWith("calendar");
  });
});

const chat = (id: string, title: string): ChatMeta => ({
  id, projectId: "p1", title, createdAt: 0, updatedAt: 0, pinned: false, tier: "high", effort: "medium", mode: "auto",
});

describe("Command palette Nebula chats", () => {
  afterEach(() => {
    nebulaChats = [];
    nebulaMessages = {};
  });

  it("finds a chat by its messages and opens it in The Nebula", () => {
    nebulaChats = [chat("c1", "Refactor"), chat("c2", "Docs")];
    nebulaMessages = { c1: [{ id: "m1", role: "user", blocks: [{ kind: "text", text: "the login loop again" }], createdAt: 0 }] };
    renderPalette();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "login" } });
    const group = screen.getByText("Nebula Chats").closest("[cmdk-group]") as HTMLElement;
    expect([...group.querySelectorAll("[cmdk-item] p")].map((p) => p.textContent)).toEqual(["Refactor", "the login loop again"]);
    fireEvent.click(screen.getByText("Refactor"));
    expect(localStorage.getItem(ACTIVE_KEY)).toBe("c1");
    expect(onNavigate).toHaveBeenCalledWith("nebula");
  });

  it("shows the project name when only the title matches", () => {
    nebulaChats = [chat("c1", "Fix login")];
    renderPalette();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "login" } });
    expect(screen.getByText("luna")).toBeTruthy();
  });
});

describe("Command palette with uninstalled modules", () => {
  afterEach(() => {
    nebulaChats = [];
    nebulaMessages = {};
  });

  const search = (value: string) => fireEvent.change(screen.getByRole("combobox"), { target: { value } });

  it("shows task results while Tasks is installed", () => {
    tasks = [task({ id: "t1", name: "Write report" })];
    renderPalette();
    search("report");
    expect(screen.getByText("Tasks")).toBeInTheDocument();
    expect(screen.getByText("Write report")).toBeInTheDocument();
  });

  it("files a logged expense under the category its rule matches", () => {
    renderPalette();
    search("log 25 for Lunch");
    fireEvent.click(screen.getByText("ENTER"));
    expect(addTransaction).toHaveBeenCalledWith(expect.objectContaining({ name: "Lunch", amount: 25, categoryId: "f1" }));
  });

  it("leaves a logged expense uncategorised when nothing matches", () => {
    renderPalette();
    search("log 9 for Gadget");
    fireEvent.click(screen.getByText("ENTER"));
    expect(addTransaction).toHaveBeenCalledWith(expect.objectContaining({ name: "Gadget", categoryId: "" }));
  });

  it("leaves out task results and task actions without Tasks", () => {
    installedModules.uninstall("tasks");
    tasks = [task({ id: "t1", name: "Write report" })];
    renderPalette();
    search("report");
    expect(screen.queryByText("Tasks")).toBeNull();
    expect(screen.queryByText("Task actions")).toBeNull();
    expect(screen.queryByText("Write report")).toBeNull();
  });

  it("leaves out Nebula chats without The Nebula", () => {
    nebulaChats = [chat("c1", "Fix login")];
    installedModules.uninstall("nebula");
    renderPalette();
    search("login");
    expect(screen.queryByText("Nebula Chats")).toBeNull();
    expect(screen.queryByText("Fix login")).toBeNull();
  });

  it("leaves out recent tasks, task quick actions and Settings sections of uninstalled modules", () => {
    installedModules.uninstall("tasks");
    installedModules.uninstall("nebula");
    tasks = [task({ id: "t1", name: "Write report" })];
    recordRecent({ kind: "task", id: "t1", title: "Write report" });
    recordRecent({ kind: "note", id: "Plan.md", title: "Plan" });
    renderPalette();
    expect(screen.queryByText("Write report")).toBeNull();
    expect(screen.getByText("Plan")).toBeInTheDocument();
    expect(screen.queryByText("Add a new task")).toBeNull();
    expect(screen.getByText("Add a new event")).toBeInTheDocument();

    search("engine");
    expect(screen.queryByText("Settings → The Engine")).toBeNull();
  });

  it("lists the Settings section of an installed module", () => {
    renderPalette();
    search("engine");
    expect(screen.getByText("Settings → The Engine")).toBeInTheDocument();
  });
});

describe("Command palette jumps", () => {
  const type = (value: string) => fireEvent.change(screen.getByRole("combobox"), { target: { value } });

  it("opens a matched task in its form instead of only switching tabs", () => {
    tasks = [task({ id: "t1", name: "Write report" })];
    renderPalette();
    type("report");
    fireEvent.click(screen.getByText("Write report"));
    expect(appUi.getState().editingTask?.id).toBe("t1");
    expect(appUi.getState().showTaskForm).toBe(true);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("opens a matched transaction in its form", () => {
    transactions = [{ id: "x1", name: "Ramen", amount: 18, type: "expense", categoryId: "f1", date: "2026-10-09" }];
    renderPalette();
    type("ramen");
    fireEvent.click(screen.getByText("Ramen"));
    expect(appUi.getState().editingTransaction?.id).toBe("x1");
    expect(appUi.getState().showTransactionForm).toBe(true);
  });

  it("jumps to a module that had no row, and to one game", () => {
    fun.add({ id: "wordle", name: "Wordle", url: "https://www.nytimes.com/games/wordle/index.html" });
    renderPalette();
    type("horizon");
    fireEvent.click(screen.getByText("Open The Horizon"));
    expect(onNavigate).toHaveBeenCalledWith("calendar");
    type("wordle");
    fireEvent.click(screen.getByText("Wordle"));
    expect(fun.getState().activeId).toBe("wordle");
    expect(onNavigate).toHaveBeenCalledWith("fun");
    fun.remove("wordle");
  });

  it("lists a Nebula project and an in-app shortcut", () => {
    renderPalette();
    type("luna");
    fireEvent.click(screen.getByText("C:/code/luna"));
    expect(onNavigate).toHaveBeenCalledWith("nebula");
    type(KEYMAP[0].title);
    expect(screen.getByText(`${KEYMAP_CATEGORY_LABELS[KEYMAP[0].category]} shortcut`)).toBeInTheDocument();
  });
});

describe("Command palette empty state and mail", () => {
  it("shows the search hint, then Recent, then Vault", () => {
    recordRecent({ kind: "note", id: "Plan.md", title: "Plan" });
    renderPalette();
    const text = document.body.textContent ?? "";
    const hint = text.indexOf("Search for anything");
    expect(hint).toBeGreaterThanOrEqual(0);
    expect(hint).toBeLessThan(text.indexOf("Recent"));
    expect(text.indexOf("Recent")).toBeLessThan(text.indexOf("Quick Add to Vault"));
  });

  it("sends the open item somewhere, and only while one is open", () => {
    const { unmount } = renderPalette();
    expect(screen.queryByText("Send to")).toBeNull();
    unmount();
    appUi.setOpened({ item: { kind: "job", id: "Jobs/fern.md", title: "Fern" }, leave: () => true });
    renderPalette();
    expect(screen.getByText("Send to")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "make a task" } });
    fireEvent.click(screen.getByText("Make a task"));
    expect(onClose).toHaveBeenCalled();
    expect(appUi.getState()).toMatchObject({ showTaskForm: true, draft: { target: "task", source: { id: "Jobs/fern.md" } } });
    appUi.setOpened(null);
    appUi.setDraft(null);
    appUi.setShowTaskForm(false);
  });

  it("finds mail by company and hides the hint while typing", () => {
    mailItems = [
      { id: "m1", subject: "Thanks for applying", from: "Careers", fromAddress: "jobs@acme.test", company: "Acme", snippet: "", receivedAt: "2026-11-01T00:00:00Z", url: "https://mail.test/m1" },
    ];
    renderPalette();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "acme" } });
    expect(screen.getByText("Thanks for applying")).toBeInTheDocument();
    expect(screen.queryByText(/Search for anything/)).toBeNull();
    mailItems = [];
  });
});
