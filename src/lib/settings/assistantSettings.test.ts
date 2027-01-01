import { beforeEach, describe, expect, it } from "vitest";
import { ASSISTANT_KEY, assistantAi, assistantSettings, parseAssistant } from "./assistantSettings";

beforeEach(() => {
  localStorage.clear();
  assistantSettings._reset();
});

describe("an AI per feature", () => {
  it("uses the assistant's AI until a feature has its own", () => {
    assistantSettings.set({ aiProvider: "claude", aiModel: "claude-haiku-5-5" });
    expect(assistantAi("signal")).toEqual({ provider: "claude", model: "claude-haiku-5-5" });
    assistantSettings.setFeature("signal", { aiProvider: "codex", aiModel: "" });
    expect(assistantAi("signal")).toEqual({ provider: "codex", model: undefined });
    expect(assistantAi("orbit")?.provider).toBe("claude");
    assistantSettings.setFeature("orbit", { aiProvider: "none" });
    expect(assistantAi("orbit")).toBeNull();
    assistantSettings._reset();
    expect(assistantAi("signal")?.provider).toBe("codex");
    assistantSettings.setFeature("signal", null);
    expect(assistantAi("signal")?.provider).toBe("claude");
  });

  it("keeps Downloads off until it is picked", () => {
    assistantSettings.set({ aiProvider: "claude" });
    expect(assistantAi("downloads")).toBeNull();
    assistantSettings.setFeature("downloads", { aiProvider: "gemini" });
    expect(assistantAi("downloads")?.provider).toBe("gemini");
  });

  it("reads old and broken settings", () => {
    localStorage.setItem(ASSISTANT_KEY, '{"aiProvider":"nim","aiModel":"m"}');
    assistantSettings._reset();
    expect(assistantAi("voyage")).toEqual({ provider: "nim", model: "m" });
    expect(parseAssistant('{"features":{"signal":{"aiProvider":"evil"},"other":{}}}').features).toEqual({ signal: { aiProvider: "none", aiModel: "" } });
    expect(parseAssistant("nope").features).toEqual({});
  });
});
