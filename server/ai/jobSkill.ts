import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { browserPermissions, browserPrompt, CHROME, NO_BROWSER, openBrowser, ruleFor, VELA_TOOLS, type Browser, type BrowserRule } from "./browser";
import { editRule, EFFORTS, GITHUB, GITHUB_WRITES, MODEL, modelArgs, parseImages, runArgs, runCli, SESSION, stepOf, type RunEvent } from "./claudeRun";
import { AiError } from "./errors";

const MARK = ".claude/commands/search.md";
const DATA_FILE = "me.path";
const VAULT_DATA = "career/jobs/me";
const FILES = { tracker: "tracker.csv", preferences: "preferences.md", companies: "companies.json", profile: "profile.md" } as const;
const WRITABLE = ["tracker", "preferences", "companies"] as const;
type Writable = (typeof WRITABLE)[number];
const MAX_TEXT = 60_000;
const MAX_FILE = 8 * 1024 * 1024;
const FILL = ["computer", "browser_batch", "form_input", "file_upload"];
const RUNS = ["node tools/fetch-jobs.mjs", "node tools/cache.mjs", "tectonic", "tools/tectonic/tectonic.exe", "./tools/tectonic/tectonic.exe", "tools/tectonic/tectonic", "./tools/tectonic/tectonic"];
const TOGETHER = { CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1" };
const HELPER = /^(haiku|sonnet|opus|fable)$/;
const TOO_OLD = "This chat can't go on any more. Start a new one.";

const NO_SKILL = "Pick your ai-job-application folder in Settings, The Voyage";

export function skillFolder(dir: unknown, home = homedir()): string {
  const picked = typeof dir === "string" ? dir.trim() : "";
  const folder = picked || path.join(home, "Documents", "ai-job-application");
  if (picked && !path.isAbsolute(picked)) throw new AiError("Enter the whole path of the folder", 400);
  if (!existsSync(path.join(folder, MARK))) throw new AiError(picked ? "That folder has no ai-job-application in it. Pick the one that holds .claude and me" : NO_SKILL, 404);
  return path.resolve(folder);
}

const isFolder = (at: string) => existsSync(at) && statSync(at).isDirectory();
const isIn = (root: string, at: string) => {
  const from = path.relative(root, at);
  return !!from && !path.isAbsolute(from) && from.split(path.sep)[0] !== "..";
};

function vaultOf(vault: unknown): string {
  if (!vault) return "";
  if (typeof vault !== "string" || !path.isAbsolute(vault) || !isFolder(vault)) throw new AiError("Your vault folder could not be found. Connect it and try again", 400);
  return path.resolve(vault);
}

export function dataFolder(folder: string, vault: string, picked: unknown = ""): string {
  if (typeof picked === "string" && picked.trim()) {
    const at = vault && path.resolve(vault, picked.trim());
    if (!at || !isIn(vault, at) || !isFolder(at)) throw new AiError("Your job data folder is not in the vault. Change it in Settings, The Voyage", 400);
    return at;
  }
  const named = textOf(path.join(folder, DATA_FILE)).split(/\r?\n/)[0]!.replace(/^\uFEFF/, "").trim();
  if (named) {
    const at = path.resolve(folder, named);
    if (!isFolder(at) || !(isIn(folder, at) || (vault && isIn(vault, at)))) throw new AiError(`The folder in ${DATA_FILE} could not be found in your vault. Pick the job data folder in Settings, The Voyage`, 400);
    return at;
  }
  const own = vault && path.join(vault, VAULT_DATA);
  return own && isFolder(own) ? own : path.join(folder, "me");
}

const obj = (body: unknown) => (body ?? {}) as Record<string, unknown>;
const textOf = (file: string) => (existsSync(file) ? readFileSync(file, "utf-8") : "");
const stamp = (now = new Date()) => now.toISOString().slice(0, 19).replace("T", "-").replaceAll(":", "");

function put(file: string, content: string | Buffer) {
  mkdirSync(path.dirname(file), { recursive: true });
  const draft = `${file}.luna-tmp`;
  writeFileSync(draft, content);
  renameSync(draft, file);
}

export function readSkill(body: unknown, home?: string) {
  const { dir: picked, vault, data } = obj(body);
  const dir = skillFolder(picked, home);
  const me = dataFolder(dir, vaultOf(vault), data);
  const at = (name: keyof typeof FILES) => textOf(path.join(me, FILES[name]));
  return { dir, tracker: at("tracker"), preferences: at("preferences"), companies: at("companies"), profile: at("profile"), resume: existsSync(path.join(me, "resume.tex")) };
}

export function writeSkill(body: unknown): { ok: true } {
  const { dir, file, text, before, vault, data } = obj(body);
  const folder = skillFolder(dir);
  if (!WRITABLE.includes(file as Writable) || typeof text !== "string" || typeof before !== "string" || text.length > MAX_FILE) throw new AiError("That file can't be changed here", 400);
  const target = path.join(dataFolder(folder, vaultOf(vault), data), FILES[file as Writable]);
  if (textOf(target) !== before) throw new AiError("The file changed in the meantime. Try again.", 409);
  put(target, text);
  return { ok: true };
}

export function importResume(body: unknown): { path: string; ready: boolean } {
  const { dir, name, content, vault, data } = obj(body);
  const me = dataFolder(skillFolder(dir), vaultOf(vault), data);
  const kind = typeof name === "string" ? path.extname(name).toLowerCase() : "";
  if ((kind !== ".tex" && kind !== ".pdf") || typeof content !== "string") throw new AiError("Pick a .tex or .pdf resume", 400);
  const bytes = Buffer.from(content, "base64");
  if (!bytes.length || bytes.length > MAX_FILE) throw new AiError("The resume is empty or over 8 MB", 400);
  const text = kind === ".tex" ? bytes.toString("utf-8") : "";
  if (kind === ".pdf" ? !bytes.subarray(0, 1024).includes("%PDF-") : !text.includes("\\begin{document}")) throw new AiError(`This is not a readable ${kind} file`, 400);
  const at = stamp();
  const master = path.join(me, "resume.tex");
  const kept = path.join(me, `backups/resume-${at}.tex`);
  if (existsSync(master)) {
    mkdirSync(path.dirname(kept), { recursive: true });
    copyFileSync(master, kept);
  }
  if (/^\s*%%BEGIN\b/m.test(text)) {
    put(master, bytes);
    return { path: "me/resume.tex", ready: true };
  }
  const saved = `resumes/imported-${at}${kind}`;
  put(path.join(me, saved), bytes);
  return { path: `me/${saved}`, ready: false };
}

interface SkillRun {
  dir: string;
  data: string;
  text: string;
  session: string;
  resume: boolean;
  model: string;
  effort: string;
  fill: string;
  write: string;
  vault: string;
  images: string[];
  once?: boolean;
}

const helper = (model: unknown) => (typeof model === "string" && HELPER.test(model) ? model : "");

export function parseSkillRun(body: unknown): SkillRun {
  const { dir, text, session, resume, model = "", effort = "", vault: given, data, images, once, fill, write } = obj(body);
  if (typeof text !== "string" || !text.trim() || text.length > MAX_TEXT) throw new AiError("The message is empty or too long");
  if (typeof session !== "string" || !SESSION.test(session)) throw new AiError("That chat is not known");
  if (typeof model !== "string" || !MODEL.test(model) || !EFFORTS.includes(effort as string)) throw new AiError("That model name can't be used. Change it in Settings, The Voyage");
  const vault = vaultOf(given);
  const folder = skillFolder(dir);
  return { dir: folder, data: dataFolder(folder, vault, data), text, session, resume: resume === true, model, effort: effort as string, fill: helper(fill), write: helper(write), vault, images: vault ? parseImages(images) : [], ...(once === true && { once }) };
}

export const skillSettings = (dir: string, browser: Browser = NO_BROWSER, data = path.join(dir, "me")) => ({
  disableAllHooks: true,
  permissions: {
    allow: [
      "Skill",
      "Agent",
      "WebFetch",
      "WebSearch",
      editRule(path.dirname(data), path.basename(data), "/**"),
      ...RUNS.map((run) => `Bash(${run} *)`),
      ...GITHUB,
    ],
    ask: browserPermissions(browser).ask,
    deny: [
      editRule(data, "tracker.csv.luna-tmp"),
      ...["CLAUDE.md", DATA_FILE].map((file) => editRule(dir, file)),
      ...["tools", ".claude"].map((folder) => editRule(dir, folder, "/**")),
      ...GITHUB_WRITES,
      ...browserPermissions(browser).deny,
    ],
  },
});

const asModel = (model: string) => (model ? `, with \`model: "${model}"\`` : "");

export const skillRules = (vault: string, browser: Browser = NO_BROWSER, data = "", { fill, write }: Pick<SkillRun, "fill" | "write"> = { fill: "", write: "" }) =>
  [
    "You run inside The Voyage, a page of the Luna app. The user sees only your last message, as Markdown in a chat. Nobody can answer while you work: finish what you can, then ask in that last message, and the user's next message is the answer.",
    "Keep the last message short, at most 8 lines, even where a command asks for a table or a full report. Luna puts a link to the card of every posting you added or changed under your message, and the card shows its score, state, date and `notes`. So never list or table postings, and never repeat what a card shows: put the biggest gap or the reason for a score in `notes`, in one short sentence. Say only the result, what is blank or needs a look, and the question you have. The answers you wrote for a form are in the open form and in `answers.md`; do not repeat them.",
    "Never submit an application, even when a command says to or the user approves one. Fill in the form, leave it open in the browser, set the row to `prepared`, and tell the user to check it and press submit. Never press a button that sends, applies or finishes, such as Submit, Send, Apply now or Easy Apply, and never press Enter in a form. When the user says they submitted one, set its row to `submitted`.",
    `Split browser and reading work over subagents, all sent in one message so that they run at the same time. Filling in forms: one subagent for each form${asModel(fill)}, given the address of the form, the finished answers, the path of the resume, the profile, the "Form answers" and the rule above; it reports what it filled and left blank. Searching: one subagent for each site that needs a browser, and one for about every five postings to read and score, without a model of their own; they only report, and you alone write me/tracker.csv. Check what comes back before you use it.`,
    `Tailoring a resume, writing a cover letter and free-text answers are never for the subagents that fill in forms.${write ? ` Do them yourself when you are ${write}, else hand them to subagents${asModel(write)}.` : ""}`,
    browser.vela && "In Vela, open a form by its own address where it has one, since Vela holds back a button named Apply until the user says yes. In a field with suggestions, type, then click the suggestion. Read the form once more when it is filled. Every filled form has to be handed over by the one who filled it, with user and an ask such as `Check this form and press Submit`, and no step after it: otherwise its tab closes.",
    "In the shell only `node tools/fetch-jobs.mjs`, `node tools/cache.mjs`, tectonic, reading GitHub with `gh`, and plain reading such as cat, head, grep, sort and wc work. Python, `node -e`, awk, curl, mkdir, rm and heredocs (`<<`) are refused, and one refused part refuses the whole line. To hand over data, save it in `me/` with Write and pass the file, as in `node tools/cache.mjs filter < me/feed.json > me/new.json`, and use these two names again each time. Change me/tracker.csv with Edit, and count or compare its rows by reading them.",
    "When a tool is refused, first do the same thing in a way that is allowed here, such as the allowed parts of a line on their own. Only when nothing allowed does it, go on without it and say what was left out.",
    data && `The user keeps their job data in ${data}. Wherever a command, a file or a line here says \`me/\`, use that folder by its whole path, and never the \`me\` folder beside the commands. So that the tools use it too, always add \`--companies "${path.join(data, "companies.json")}"\` to fetch-jobs.mjs and \`--cache "${path.join(data, "cache.json")}"\` to cache.mjs, whatever the command.`,
    browserPrompt(browser),
    "Keep the header line and column order of me/tracker.csv. Luna reads it, and may change `status`, `furthest_round` and `date` in it from the user's mail, so read it again before you change it.",
    "When the user tells you something about themselves, save it as the profile rules say, even when they ask nothing.",
    vault && `The user's notes are in ${vault}, for reading only. When you sync the profile, after GitHub and LinkedIn also search them for projects, jobs, awards and results the profile lacks, and tag those \`told\`. Skip its Photos, Observatory and Daily folders. Never copy anything private that a resume would not use.`,
  ]
    .filter(Boolean)
    .join("\n");

export function skillStep(name: string, input: Record<string, unknown>): string {
  if (name === "WebFetch") return "Reading a page…";
  if (name === "WebSearch") return "Searching the web…";
  if (name === "Agent" || name === "Task") return "Handing out a part of the work…";
  if (name === "Bash") {
    const run = String(input.command ?? "");
    if (run.includes("fetch-jobs")) return "Collecting postings…";
    if (run.includes("cache.mjs")) return "Checking which postings are new…";
    if (run.includes("tectonic")) return "Building the PDF…";
    return run.includes("gh api") ? "Reading GitHub…" : "Running a tool…";
  }
  if (name === "Write" || name === "Edit") return "Saving to your job folder…";
  if (name === "Read" || name === "Glob" || name === "Grep") return "Reading your job folder…";
  if (name === `${VELA_TOOLS}act`) return "Working in Vela…";
  if (name.startsWith(CHROME) && FILL.includes(name.slice(CHROME.length))) return "Working in Chrome…";
  return stepOf(name, input);
}

export async function runSkill(input: SkillRun, write: (e: RunEvent) => void, signal: AbortSignal, bin?: string | null, setting: BrowserRule = "never", vela?: string): Promise<void> {
  const browser = await openBrowser(ruleFor(setting, input.once), vela);
  const more = [`--append-system-prompt=${skillRules(input.vault, browser, input.data === path.join(input.dir, "me") ? "" : input.data, input)}`, ...(input.vault ? [`--add-dir=${input.vault}`] : []), ...modelArgs(input)];
  const args = runArgs(input, skillSettings(input.dir, browser, input.data), { browser, sources: "user,project", tools: "Read,Glob,Grep,Edit,Write,Bash,WebFetch,WebSearch,Skill,Agent", more });
  return runCli({ dir: input.dir, text: input.text, vault: input.vault, images: input.images, args, step: skillStep, tooOld: TOO_OLD, browser: browser.rule, env: TOGETHER }, write, signal, bin);
}
