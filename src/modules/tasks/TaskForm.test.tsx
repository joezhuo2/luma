import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render as renderBare, screen, waitFor } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Task } from "@/contexts/AppContext";

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: TooltipProvider });

const addTask = vi.fn();
const updateTask = vi.fn();
// Applies each change through updateTask, so the assertions see the writes.
const rescheduleTasks = vi.fn((changes: { id: string; updates: Partial<Task> }[]) => {
  for (const { id, updates } of changes) updateTask(id, updates);
});

const taskCategories = [{ id: "c1", name: "Work", color: "hsl(0 0% 50%)" }];

let tasks: Task[] = [];

vi.mock("@/modules/observatory/TopicLinkControl", () => ({ TopicChips: () => null, TopicLinkControl: () => null }));
vi.mock("@/contexts/AppContext", () => ({
  useAppActions: () => ({ addTask, updateTask, rescheduleTasks }),
  useTaskCategories: () => taskCategories,
  useTasks: () => tasks,
}));

vi.mock("@/hooks/useVault", () => ({
  useVaultNotes: () => ({ data: { notes: [{ path: "Projects/Plan.md", title: "Plan" }] } }),
}));

// jsdom has no layout, so ThemedSelect's keep-the-active-row-visible call needs a stub.
Element.prototype.scrollIntoView = () => {};

const linkAdd = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/hooks/useItemLinks", () => ({ useLinkActions: () => ({ add: linkAdd }) }));
vi.mock("@/components/links/Related", () => ({ RelatedList: () => null, ItemActions: () => null }));

const { TaskForm } = await import("./TasksPage");
const { appUi } = await import("@/lib/app/appUi");
const { draftFor } = await import("@/lib/items/sendTo");

function pickRepeat(label: string) {
  fireEvent.click(screen.getByRole("combobox", { name: "Repeat" }));
  fireEvent.click(screen.getByRole("option", { name: label }));
}

const editing: Task = {
  id: "t1",
  name: "Gym",
  startDate: "2026-09-01",
  startTime: "09:00",
  endDate: "2026-09-01",
  endTime: "10:00",
  priority: "medium",
  categoryId: "c1",
  completed: false,
};

describe("TaskForm dialog", () => {
  it("is a labelled modal dialog, focuses the name, closes on Escape and returns focus", async () => {
    const onClose = vi.fn();
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const { rerender } = render(<TaskForm onClose={onClose} />);

    const dialog = screen.getByRole("dialog", { name: "New Task" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByPlaceholderText("Task name...")).toHaveFocus();

    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();

    rerender(<></>);
    await waitFor(() => expect(opener).toHaveFocus());
    opener.remove();
  });
});

describe("TaskForm from another item", () => {
  const mail = { kind: "mail" as const, id: "a:1", title: "Send the form", info: { url: "https://mail.example/1" } };

  it("opens filled in, saves nothing by itself, and links the new task to its source", async () => {
    addTask.mockReset().mockResolvedValue("t9");
    appUi.setDraft(draftFor("task", mail));
    const onClose = vi.fn();
    render(<TaskForm onClose={onClose} />);
    expect(screen.getByPlaceholderText("Task name...")).toHaveValue("Send the form");
    expect(addTask).not.toHaveBeenCalled();
    expect(linkAdd).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Add Task" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(addTask).toHaveBeenCalledWith(expect.objectContaining({ name: "Send the form", notes: expect.stringContaining("https://mail.example/1") }));
    expect(linkAdd).toHaveBeenCalledWith(expect.objectContaining({ kind: "task", id: "t9" }), expect.objectContaining({ kind: "mail", id: "a:1" }));
    expect(appUi.getState().draft).toBeNull();
    linkAdd.mockClear();
  });

  it("links nothing when the save fails or the form is closed", async () => {
    addTask.mockReset().mockResolvedValue(null);
    appUi.setDraft(draftFor("task", mail));
    const onClose = vi.fn();
    render(<TaskForm onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Add Task" }));
    await waitFor(() => expect(addTask).toHaveBeenCalled());
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
    expect(linkAdd).not.toHaveBeenCalled();
    appUi.setDraft(null);
  });
});

describe("TaskForm repeats", () => {
  beforeEach(() => {
    addTask.mockClear();
    updateTask.mockClear();
  });

  it("saves a weekly repeat on the chosen weekdays", () => {
    render(<TaskForm onClose={() => {}} editingTask={editing} />);
    pickRepeat("Weekly on…");
    // 2026-09-01 is a Tuesday, so it starts selected; swap it for Mon/Wed/Fri.
    fireEvent.click(screen.getByRole("button", { name: "Tue" }));
    for (const day of ["Mon", "Wed", "Fri"]) fireEvent.click(screen.getByRole("button", { name: day }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(updateTask).toHaveBeenCalledWith("t1", expect.objectContaining({ repeat: { kind: "weekly", weekdays: [1, 3, 5] } }));
  });

  it("saves an after-completion repeat with its day count", () => {
    render(<TaskForm onClose={() => {}} editingTask={editing} />);
    pickRepeat("N days after done");
    fireEvent.change(screen.getByRole("spinbutton", { name: "Days" }), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(updateTask).toHaveBeenCalledWith("t1", expect.objectContaining({ repeat: { kind: "after", every: 4 } }));
  });

  it("clears the repeat when set back to does not repeat", () => {
    render(<TaskForm onClose={() => {}} editingTask={{ ...editing, repeat: { kind: "monthly" } }} />);
    expect(screen.getByText(/On the 1st of each month/)).toBeInTheDocument();
    pickRepeat("Does not repeat");
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    const updates = updateTask.mock.calls[0][1];
    expect("repeat" in updates).toBe(true);
    expect(updates.repeat).toBeUndefined();
  });

  it("does not repeat a weekly task with no weekdays picked", () => {
    render(<TaskForm onClose={() => {}} />);
    fireEvent.change(screen.getByPlaceholderText("Task name..."), { target: { value: "Chore" } });
    pickRepeat("Weekly on…");
    const selected = screen.getAllByRole("button", { pressed: true });
    for (const b of selected) fireEvent.click(b);
    expect(screen.getByText(/Pick at least one day/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add Task" }));
    expect(addTask).toHaveBeenCalledWith(expect.objectContaining({ repeat: undefined }));
  });
});

describe("TaskForm estimates", () => {
  beforeEach(() => {
    addTask.mockClear();
    updateTask.mockClear();
  });

  it("saves a quick-pick estimate on a new task", () => {
    render(<TaskForm onClose={() => {}} />);
    fireEvent.change(screen.getByPlaceholderText("Task name..."), { target: { value: "Write report" } });
    fireEvent.click(screen.getByRole("button", { name: "1h" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Task" }));
    expect(addTask).toHaveBeenCalledWith(expect.objectContaining({ name: "Write report", estimateMinutes: 60 }));
  });

  it("takes a custom number of minutes", () => {
    render(<TaskForm onClose={() => {}} editingTask={editing} />);
    fireEvent.change(screen.getByRole("spinbutton", { name: "Estimate in minutes" }), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(updateTask).toHaveBeenCalledWith("t1", expect.objectContaining({ estimateMinutes: 50 }));
  });

  it("clears an estimate when its lit chip is tapped again", () => {
    render(<TaskForm onClose={() => {}} editingTask={{ ...editing, estimateMinutes: 30 }} />);
    const chip = screen.getByRole("button", { name: "30m" });
    expect(chip).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(chip);
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    const updates = updateTask.mock.calls[0][1];
    expect("estimateMinutes" in updates).toBe(true);
    expect(updates.estimateMinutes).toBeUndefined();
  });
});

describe("TaskForm notes and subtasks", () => {
  const parent: Task = { ...editing, id: "p1", name: "Move house" };

  beforeEach(() => {
    addTask.mockClear();
    updateTask.mockClear();
    tasks = [editing, parent];
  });

  function pickParent(label: string) {
    fireEvent.click(screen.getByRole("combobox", { name: "Subtask of" }));
    fireEvent.click(screen.getByRole("option", { name: label }));
  }

  it("saves notes, a checklist and a parent on a new task", () => {
    render(<TaskForm onClose={() => {}} />);
    fireEvent.change(screen.getByPlaceholderText("Task name..."), { target: { value: "Pack books" } });
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Boxes in the garage" } });
    const add = screen.getByRole("textbox", { name: "Add checklist item" });
    fireEvent.change(add, { target: { value: "Get tape" } });
    fireEvent.keyDown(add, { key: "Enter" });
    pickParent("Move house");
    fireEvent.click(screen.getByRole("button", { name: "Add Task" }));
    expect(addTask).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Pack books",
        notes: "Boxes in the garage",
        checklist: [expect.objectContaining({ text: "Get tape", done: false })],
        parentId: "p1",
      }),
    );
  });

  it("clears notes, checklist and parent when emptied", () => {
    render(
      <TaskForm
        onClose={() => {}}
        editingTask={{ ...editing, notes: "Old", checklist: [{ id: "i1", text: "Step", done: false }], parentId: "p1" }}
      />,
    );
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "Delete Step" }));
    pickParent("None (top level)");
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    const updates = updateTask.mock.calls[0][1];
    for (const key of ["notes", "checklist", "parentId"]) {
      expect(key in updates).toBe(true);
      expect(updates[key]).toBeUndefined();
    }
  });

  it("ticks and renames checklist items", () => {
    render(<TaskForm onClose={() => {}} editingTask={{ ...editing, checklist: [{ id: "i1", text: "Step", done: false }] }} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Step" }));
    fireEvent.click(screen.getByText("Step"));
    const rename = screen.getByRole("textbox", { name: "Rename item" });
    fireEvent.change(rename, { target: { value: "First step" } });
    fireEvent.keyDown(rename, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(updateTask).toHaveBeenCalledWith(
      "t1",
      expect.objectContaining({ checklist: [{ id: "i1", text: "First step", done: true }] }),
    );
  });

  it("does not offer nesting for a task that has subtasks", () => {
    tasks = [parent, { ...editing, parentId: "p1" }];
    render(<TaskForm onClose={() => {}} editingTask={parent} />);
    expect(screen.queryByRole("combobox", { name: "Subtask of" })).not.toBeInTheDocument();
    expect(screen.getByText(/has subtasks of its own/)).toBeInTheDocument();
  });
});

function pickTime(label: string, option: string | RegExp) {
  fireEvent.click(screen.getByRole("combobox", { name: label }));
  fireEvent.click(screen.getByRole("option", { name: option }));
}

describe("TaskForm end time follows start time", () => {
  beforeEach(() => {
    updateTask.mockClear();
  });

  it("sets the end an hour after a new start", () => {
    render(<TaskForm onClose={() => {}} editingTask={editing} />);
    pickTime("Start time", /^8:00\s?AM$/i);
    expect((screen.getByRole("combobox", { name: "End time" }) as HTMLInputElement).value).toMatch(/9:00\s?AM/i);
  });

  it("still lets the end be changed on its own afterwards", () => {
    render(<TaskForm onClose={() => {}} editingTask={editing} />);
    pickTime("Start time", /^8:00\s?AM$/i);
    pickTime("End time", /^11:30\s?AM$/i);
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(updateTask).toHaveBeenCalledWith("t1", expect.objectContaining({ startTime: "08:00", endTime: "11:30" }));
  });

  it("rolls the end date past midnight", () => {
    render(<TaskForm onClose={() => {}} editingTask={editing} />);
    pickTime("Start time", /^11:30\s?PM$/i);
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(updateTask).toHaveBeenCalledWith("t1", expect.objectContaining({ endDate: "2026-09-02", endTime: "00:30" }));
  });

  it("offers Undo only when the dates or times moved", () => {
    rescheduleTasks.mockClear();
    const { unmount } = render(<TaskForm onClose={() => {}} editingTask={editing} />);
    pickTime("Start time", /^8:00\s?AM$/i);
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(rescheduleTasks).toHaveBeenCalledWith([expect.objectContaining({ id: "t1" })], `${editing.name} rescheduled`);
    unmount();

    rescheduleTasks.mockClear();
    render(<TaskForm onClose={() => {}} editingTask={editing} />);
    pickRepeat("Weekly on…");
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(rescheduleTasks).not.toHaveBeenCalled();
    expect(updateTask).toHaveBeenCalledWith("t1", expect.objectContaining({ repeat: expect.anything() }));
  });
});

describe("TaskForm linked note", () => {
  beforeEach(() => {
    addTask.mockClear();
    updateTask.mockClear();
  });

  it("links a searched vault note", () => {
    render(<TaskForm onClose={() => {}} editingTask={editing} />);
    fireEvent.change(screen.getByLabelText("Search vault notes"), { target: { value: "pl" } });
    fireEvent.click(screen.getByText("Plan"));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(updateTask).toHaveBeenCalledWith("t1", expect.objectContaining({ notePath: "Projects/Plan.md" }));
  });

  it("clears an existing link", () => {
    render(<TaskForm onClose={() => {}} editingTask={{ ...editing, notePath: "Projects/Plan.md" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Unlink note" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    const updates = updateTask.mock.calls[0][1];
    expect("notePath" in updates).toBe(true);
    expect(updates.notePath).toBeUndefined();
  });
});

describe("TaskForm saving", () => {
  beforeEach(() => addTask.mockReset());
  const type = (name: string) => fireEvent.change(screen.getByPlaceholderText("Task name..."), { target: { value: name } });
  const press = () => fireEvent.click(screen.getByRole("button", { name: "Add Task" }));

  it("adds one task for a double click", async () => {
    addTask.mockResolvedValue("t9");
    const onClose = vi.fn();
    render(<TaskForm onClose={onClose} />);
    type("Essay");
    press();
    press();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    press();
    expect(addTask).toHaveBeenCalledTimes(1);
  });

  it("stays open with the text when the save fails, and can be retried", async () => {
    addTask.mockResolvedValueOnce(null).mockResolvedValueOnce("t9");
    const onClose = vi.fn();
    render(<TaskForm onClose={onClose} />);
    type("Essay");
    press();
    await act(async () => {});
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue("Essay")).toBeInTheDocument();
    press();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("ignores Escape once something was typed", () => {
    const onClose = vi.fn();
    render(<TaskForm onClose={onClose} />);
    type("Essay");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });
});
