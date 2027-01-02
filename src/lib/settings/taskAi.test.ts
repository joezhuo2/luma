import { beforeEach, describe, expect, it } from "vitest";
import { claudeFor, taskAi, taskChoices } from "./taskAi";

beforeEach(() => {
  localStorage.clear();
  taskChoices._reset();
});

describe("the AI of each task", () => {
  it("writes The Signal with Opus at high effort until something else is picked", () => {
    expect(claudeFor("signal-chat")).toEqual({ model: "opus", effort: "high" });
    taskChoices.set("signal-study", { model: "sonnet", effort: "low" });
    taskChoices._reset();
    expect(claudeFor("signal-study")).toEqual({ model: "sonnet", effort: "low" });
    expect(claudeFor("signal-today")).toEqual({ model: "opus", effort: "high" });
  });

  it("searches and fills in forms with Haiku, writes with Opus, and keeps the old model for the chat", () => {
    localStorage.setItem("luna-jobs-skill", JSON.stringify({ dir: "", model: "sonnet" }));
    expect(claudeFor("voyage-search")).toEqual({ model: "haiku", effort: "" });
    expect(claudeFor("voyage-forms").model).toBe("haiku");
    expect(claudeFor("voyage-apply").model).toBe("opus");
    expect(claudeFor("voyage-chat").model).toBe("sonnet");
    taskChoices.set("voyage-search", { model: "" });
    expect(claudeFor("voyage-search").model).toBe("");
  });

  it("gives a task its own provider, without the model of another one", () => {
    taskChoices.set("signal-drafts", { provider: "nim" });
    expect(taskAi("signal-drafts")).toEqual({ provider: "nim", model: undefined });
    expect(taskAi("signal-chat")?.provider).not.toBe("nim");
  });

  it("never hands the model of another provider to Claude", () => {
    taskChoices.set("signal-chat", { provider: "nim", model: "other/model" });
    expect(claudeFor("signal-chat").model).toBe("opus");
    taskChoices.set("signal-chat", { provider: "claude", model: "haiku" });
    expect(claudeFor("signal-chat").model).toBe("haiku");
  });

  it("ignores saved nonsense", () => {
    localStorage.setItem("luna-task-ai", JSON.stringify({ "signal-chat": { provider: "x", model: 3, effort: "huge" }, other: {} }));
    expect(claudeFor("signal-chat")).toEqual({ model: "opus", effort: "high" });
  });
});
