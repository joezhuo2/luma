import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listSkills, updateSkills, type RunPlugin } from "./skills";

let home = "";
let installed: Record<string, string> = {};
let calls: string[] = [];
let broken = "";

const run: RunPlugin = async (args) => {
  const call = args.join(" ");
  calls.push(call);
  if (broken && call.includes(broken)) throw new Error("No network");
  if (args[0] === "list") return JSON.stringify(Object.entries(installed).map(([name, version]) => ({ id: `${name}@joezhuo2`, version, scope: "user" })));
  if (args[0] === "install" || args[0] === "update") installed[args[1].split("@")[0]] = "9.0.0";
  return "{}";
};

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), "luna-skills-"));
  mkdirSync(path.join(home, "skills", "linkedin-post-writer"), { recursive: true });
  writeFileSync(path.join(home, "skills", "linkedin-post-writer", "SKILL.md"), "mine");
  installed = {};
  calls = [];
  broken = "";
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe("the skills agents follow", () => {
  it("installs or updates from the repo and never touches an own copy", async () => {
    expect(await updateSkills({}, run, home)).toEqual([
      { name: "linkedin-post-writer", version: null, own: true },
      { name: "video-machine", version: "9.0.0", own: false },
    ]);
    expect(calls).toContain("install video-machine@joezhuo2 --scope user --json");
    await updateSkills({}, run, home);
    expect(calls).toContain("update video-machine@joezhuo2 --scope user --json");
    expect(existsSync(path.join(home, "skills", "linkedin-post-writer", "SKILL.md"))).toBe(true);
  });

  it("moves an own copy aside only when asked, and only after the new one is in", async () => {
    broken = "install linkedin";
    await expect(updateSkills({ replace: "linkedin-post-writer" }, run, home)).rejects.toThrow("No network");
    expect((await listSkills(run, home))[0].own).toBe(true);
    broken = "";
    expect((await updateSkills({ replace: "linkedin-post-writer" }, run, home))[0]).toMatchObject({ version: "9.0.0", own: false });
    expect(readdirSync(path.join(home, "skills-replaced"))).toHaveLength(1);
  });

  it("adds the repo when it is not known yet, and refuses other names and a second run", async () => {
    broken = "marketplace update";
    const first = updateSkills({}, run, home);
    expect(() => updateSkills({}, run, home)).toThrow("already");
    await first;
    expect(calls).toContain("marketplace add joezhuo2/skills");
    expect(() => updateSkills({ replace: "../x" }, run, home)).toThrow("not known");
  });
});
