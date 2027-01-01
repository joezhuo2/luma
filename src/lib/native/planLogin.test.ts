import { describe, expect, it } from "vitest";
import { loginCommand } from "./planLogin";

describe("loginCommand", () => {
  it("signs in to an account's own folder and leaves the shell as it was", () => {
    expect(loginCommand("codex", {}, true)).toBe("codex login");
    expect(loginCommand("claude", { CLAUDE_CONFIG_DIR: "C:\\Users\\O'Neil\\a" }, true)).toBe("$env:CLAUDE_CONFIG_DIR='C:\\Users\\O''Neil\\a'; claude auth login; Remove-Item Env:CLAUDE_CONFIG_DIR");
    expect(loginCommand("codex", { CODEX_HOME: "/home/o'neil/a" }, false)).toBe("CODEX_HOME='/home/o'\\''neil/a' codex login");
  });
});
