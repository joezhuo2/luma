import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const cli = vi.hoisted(() => ({ lines: [] as unknown[], stderr: "", args: [] as string[], cwd: "", stdin: "" }));
vi.mock("node:child_process", () => {
  const mock = {
    execFile: vi.fn(),
    spawn: (_bin: string, args: string[], opts: { cwd: string }) => {
      const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn() });
      Object.assign(cli, { args, cwd: opts.cwd, stdin: "" });
      child.stdin.on("data", (d) => (cli.stdin += d));
      child.stdin.on("end", () => {
        child.stderr.write(cli.stderr);
        child.stdout.on("end", () => child.emit("close", 0));
        child.stdout.end(cli.lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
      });
      return child;
    },
  };
  return { ...mock, default: mock };
});

import { editRule, folderRule, keepSettings, makeSettings, openProjects, parseRunInput, projectRules, readSettings, runClaude, runSettings, stepOf, type RunEvent } from "./claudeRun";

const dir = mkdtempSync(path.join(tmpdir(), "luna-run-"));
const session = "11111111-2222-4333-8444-555555555555";
const input = { dir, folder: "career/posts", folders: ["career/posts"], text: "Run", session, resume: false, projects: [] as string[], mode: "run" as const, model: "", effort: "", images: [] as string[], reels: "" };
const run = async (resume = false) => {
  const events: RunEvent[] = [];
  await runClaude({ ...input, resume }, (e) => events.push(e), new AbortController().signal, "claude");
  return events;
};
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => {
  mkdirSync(path.join(dir, "career/posts"), { recursive: true });
  writeFileSync(path.join(dir, "career/posts/_routine.md"), "Read `career/x-scoreboard.md`, `~/Documents/me/social.md`, `../../secret.md`, `C:/x.md` and `career/posts/YYYY-MM-DD-a.md`.");
  Object.assign(cli, { lines: [], stderr: "" });
});

describe("claude run", () => {
  it("refuses folders and sessions that are not plain", () => {
    expect(parseRunInput(input)).toEqual(input);
    const { folders: _, ...older } = input;
    expect(parseRunInput(older).folders).toEqual(["career/posts"]);
    for (const bad of [{ dir: "vault" }, { dir: path.join(dir, "gone") }, { folder: "../x" }, { folder: "a\\b" }, { folder: "" }, { folder: ".obsidian" }, { folders: [] }, { folders: ["ok", "../x"] }, { folders: "career/posts" }, { effort: "huge" }, { session: "--help" }, { text: " " }]) expect(() => parseRunInput({ ...input, ...bad })).toThrow();
  });

  it("gives a shell only without web pages, and pages only without a shell", async () => {
    expect(() => parseRunInput({ ...input, mode: "make" })).toThrow("Pick a reels folder");
    expect(() => parseRunInput({ ...input, mode: "make", reels: "reels" })).toThrow("reels folder could not be found");
    cli.lines = [{ type: "result", result: "Done" }];
    const go = async (mode: "look" | "make") => {
      await runClaude({ ...input, mode, reels: dir }, () => undefined, new AbortController().signal, "claude");
      const settings = JSON.parse(cli.args.find((a) => a.startsWith("--settings="))!.slice(11)) as { permissions: { allow: string[]; deny: string[] } };
      return { ...settings.permissions, chrome: cli.args.includes("--chrome") };
    };
    const look = await go("look");
    expect(look.chrome).toBe(true);
    expect(look.allow.some((a) => a === "Bash" || a === "PowerShell")).toBe(false);
    expect(look.allow.some((a) => a.startsWith("Read(//") && a.endsWith("/**)"))).toBe(true);
    const make = await go("make");
    expect(make.chrome).toBe(false);
    expect(make.allow).toContain("Bash");
    expect(make.allow.some((a) => a.includes("claude-in-chrome"))).toBe(false);
    expect(make.deny).toContain(keepSettings(process.cwd()));
    if (process.platform === "win32") expect(keepSettings("C:\\Users\\Ann [x]")).toBe("Edit(//c/Users/Ann \\[x\\]/.env.local)");
    expect(makeSettings({ dir, folder: "Posts", folders: ["Posts"] }, dir).permissions.deny).toEqual(expect.arrayContaining([keepSettings(dir), "Bash(git push*)", "PowerShell(gh *)", "WebFetch", editRule(dir, "Posts/_reel-routine.md")]));
  });

  it("lets Claude look at pages and write only the notes the routine names", () => {
    const { permissions } = runSettings({ dir: "C:\\Notes\\", folder: "career/posts", folders: ["career/posts"] }, "`career/x-scoreboard.md` `~/me/social.md` `../secret.md` `C:/x.md` `career/posts/YYYY-MM-DD-a.md` `.obsidian/a.md` `a/*.md`");
    expect(permissions.allow.filter((r) => /^(Edit|Read)/.test(r))).toEqual(["Edit(//c/Notes/career/posts/**)", "Edit(//c/Notes/career/x-scoreboard.md)", "Read(~/me/social.md)"]);
    expect(permissions.deny).toContain("Edit(//c/Notes/career/posts/_routine.md)");
    expect(editRule("\\\\wsl.localhost\\Ubuntu\\notes", "me", "/**")).toBe("Edit(//wsl.localhost/Ubuntu/notes/me/**)");
    expect(editRule("/home/me", "a.md")).toBe("Edit(//home/me/a.md)");
    for (const tool of ["computer", "browser_batch", "form_input", "javascript_tool"]) {
      expect(permissions.deny).toContain(`mcp__claude-in-chrome__${tool}`);
      expect(permissions.allow).not.toContain(`mcp__claude-in-chrome__${tool}`);
    }
  });

  it("writes in the folder of every site, and keeps the routine, the chats and finished analyses as they are", () => {
    const places = { dir: "C:\\Notes", folder: "career/signal", folders: ["career/x", "career/linkedin", "career/signal"] };
    for (const { allow, deny } of [runSettings(places, "").permissions, readSettings([], { rule: "never" }, places).permissions]) {
      expect(allow.filter((r) => r.startsWith("Edit"))).toEqual(["Edit(//c/Notes/career/x/**)", "Edit(//c/Notes/career/linkedin/**)", "Edit(//c/Notes/career/signal/**)"]);
      expect(deny).toEqual(expect.arrayContaining(["Edit(//c/Notes/career/signal/_routine.md)", "Edit(//c/Notes/career/signal/_chats/**)", "Edit(//c/Notes/career/x/_analysis-*.md)"]));
    }
  });

  it("reads the notes and code of the project folders by kind of file, never one that may hold a key", async () => {
    expect(folderRule("C:\\Projects\\app\\")).toBe("//c/Projects/app/**");
    expect(folderRule("\\\\wsl.localhost\\Ubuntu\\home\\me")).toBe("//wsl.localhost/Ubuntu/home/me/**");
    expect(folderRule("/home/me")).toBe("//home/me/**");
    for (const bad of ["C:\\", "/home", "\\\\wsl.localhost\\Ubuntu", "C:\\a\\..\\b", "C:\\a*", "C:\\a)b"]) expect(folderRule(bad)).toBeNull();

    const app = path.join(dir, "app");
    for (const f of ["CHANGELOG.md", ".env", "docs/results.csv", "src/main.cpp", "src/secrets.py", "config.json", "key.pem", "node_modules/a/b.js", ".git/notes.txt"]) {
      mkdirSync(path.dirname(path.join(app, f)), { recursive: true });
      writeFileSync(path.join(app, f), "x");
    }
    const gone = path.join(dir, "gone");
    expect(projectRules(await openProjects([app, gone]))).toContain(`- ${app}: CHANGELOG.md, docs/results.csv, src/main.cpp\n- ${gone}: could not be opened`);
    expect(parseRunInput({ ...input, projects: [app] }).projects).toEqual([app]);
    for (const projects of [["app"], [3], "x", Array(21).fill(app)]) expect(() => parseRunInput({ ...input, projects })).toThrow();

    cli.lines = [{ type: "result", is_error: false, result: "ok" }];
    const go = async (resume: boolean) => {
      await runClaude({ ...input, projects: [app], resume }, () => undefined, new AbortController().signal, "claude");
      const { allow, deny } = JSON.parse(cli.args.find((a) => a.startsWith("--settings="))!.slice(11)).permissions as { allow: string[]; deny: string[] };
      return { reads: allow.filter((r) => r.startsWith("Read(//")), deny, text: JSON.parse(cli.stdin).message.content[0].text as string };
    };
    const first = await go(false);
    expect(first.reads).toEqual([".md", ".csv", ".cpp"].map((kind) => `Read(${folderRule(app)}/*${kind})`));
    expect(first.deny).toEqual(expect.arrayContaining(["Read(//**/.env*)", "Read(//**/*secret*)", "Read(//**/.git/**)"]));
    expect(first.text).toContain("docs/results.csv");
    expect(first.text.endsWith("\n\nRun")).toBe(true);
    expect((await go(true)).text).toBe("Run");
  });

  it("keeps the session of a chat, which may change notes, with its model and effort", async () => {
    cli.lines = [{ type: "result", is_error: false, result: "ok" }];
    const chat = { ...input, mode: "chat" as const, model: "opus", effort: "high" };
    await runClaude(chat, () => undefined, new AbortController().signal, "claude");
    expect(cli.args).toEqual(expect.arrayContaining(["--no-chrome", "--model=opus", "--effort=high", `--session-id=${session}`]));
    expect(cli.args).not.toContain("--no-session-persistence");
    await runClaude({ ...chat, resume: true }, () => undefined, new AbortController().signal, "claude");
    expect(cli.args).toContain(`--resume=${session}`);
    cli.lines = [];
    cli.stderr = "No conversation found with session ID";
    await expect(runClaude({ ...chat, resume: true }, () => undefined, new AbortController().signal, "claude")).rejects.toThrow("Start a new one");
  });

  it("reports steps, saved notes and the last message", async () => {
    const use = (id: string, name: string, tool: object) => ({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input: tool }] } });
    const result = (id: string, is_error = false) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error }] } });
    cli.lines = [
      { type: "assistant", message: { content: [{ type: "thinking", thinking: " Look first " }, { type: "thinking", thinking: "" }] } },
      { ...use("0", "Read", { file_path: path.join(dir, "..", "far.md") }), parent_tool_use_id: "9" },
      use("1", "mcp__claude-in-chrome__navigate", { url: "https://x.com/me" }),
      use("2", "Write", { file_path: path.join(dir, "career/posts/a.md") }),
      result("2"),
      use("3", "Edit", { file_path: path.join(dir, "other.md") }),
      result("3", true),
      { type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Skip" } } },
      { type: "result", is_error: false, result: "Skip today" },
    ];
    expect(await run()).toEqual([
      { type: "thought", text: "Look first" },
      { type: "tool", id: "0", name: "Read", text: path.join(dir, "..", "far.md"), sub: true },
      { type: "step", text: "Reading your notes…" },
      { type: "tool", id: "1", name: "chrome navigate", text: "https://x.com/me" },
      { type: "step", text: "Opening x.com…" },
      { type: "tool", id: "2", name: "Write", text: "career/posts/a.md" },
      { type: "step", text: "Writing it into your notes…" },
      { type: "file", path: "career/posts/a.md" },
      { type: "tool", id: "3", name: "Edit", text: "other.md" },
      { type: "step", text: "Writing it into your notes…" },
      { type: "failed", id: "3" },
      { type: "text", text: "Skip" },
      { type: "done", text: "Skip today" },
    ]);
    expect(cli.cwd).toBe(dir);
    expect(cli.args).toEqual(expect.arrayContaining(["-p", "--chrome", "--thinking-display=summarized", "--permission-mode=dontAsk", `--session-id=${session}`]));
    expect(cli.args.find((a) => a.startsWith("--tools="))).not.toMatch(/ToolSearch/);
    expect(JSON.parse(cli.stdin).message.content[0].text).toBe("Run");
  });

  it("goes on in the same session, and says when it is gone", async () => {
    cli.lines = [{ type: "result", is_error: false, result: "ok" }];
    await run(true);
    expect(cli.args).toContain(`--resume=${session}`);
    cli.lines = [];
    cli.stderr = "No conversation found with session ID";
    await expect(run(true)).rejects.toThrow("Press Run today");
    cli.stderr = "";
    await expect(run()).rejects.toThrow("closed before it was done");
    cli.lines = [{ type: "result", is_error: true, result: "You've hit your limit" }];
    await expect(run()).rejects.toThrow("hit your limit");
  });

  it("drafts without Chrome, without changing notes and without keeping the session", async () => {
    const app = path.join(dir, "app");
    cli.lines = [{ type: "result", is_error: false, result: "[]" }];
    await runClaude({ ...input, projects: [app], mode: "draft" }, () => undefined, new AbortController().signal, "claude");
    expect(cli.args).toContain("--tools=Read,Glob,Grep,Skill,Bash");
    expect(cli.args).toContain("--no-session-persistence");
    expect(cli.args).not.toContain("--chrome");
    const { permissions } = JSON.parse(cli.args.find((a) => a.startsWith("--settings="))!.slice(11));
    expect(permissions.allow).toEqual(expect.arrayContaining(["Skill", "Bash(gh api repos/*)"]));
    expect(permissions.allow.join()).not.toMatch(/Edit|Write/);
    expect(permissions.deny).toContain("Bash(gh api * -X*)");
  });

  it("sends attached images, and only those of a chat", async () => {
    mkdirSync(path.join(dir, "career/posts/_chats/images"), { recursive: true });
    writeFileSync(path.join(dir, "career/posts/_chats/images/a1.png"), "png");
    const images = ["career/posts/_chats/images/a1.png", "career/posts/_chats/images/gone.jpg"];
    expect(parseRunInput({ ...input, images }).images).toEqual(images);
    for (const bad of ["C:/a/_chats/images/a.png", "../_chats/images/a.png", "/_chats/images/a.png", "_chats/images/a.md", "me/a.png", 3]) expect(() => parseRunInput({ ...input, images: [bad] })).toThrow("can't be used");
    expect(() => parseRunInput({ ...input, images: Array(11).fill(images[0]) })).toThrow("up to 10");
    cli.lines = [{ type: "result", is_error: false, result: "ok" }];
    await runClaude({ ...input, images }, () => undefined, new AbortController().signal, "claude");
    expect(JSON.parse(cli.stdin).message.content.slice(1)).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: Buffer.from("png").toString("base64") } },
      { type: "text", text: "(An attached image is gone or too large.)" },
    ]);
  });

  it("names each step", () => {
    expect(stepOf("Read", {})).toBe("Reading your notes…");
    expect(stepOf("mcp__claude-in-chrome__navigate", { url: "www.linkedin.com/feed" })).toBe("Opening linkedin.com…");
    expect(stepOf("mcp__claude-in-chrome__read_page", {})).toBe("Looking in Chrome…");
  });
});
