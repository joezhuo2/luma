import { DEFAULT_ACCELERATORS } from "../../src/lib/native/hotkey";
import { NOW, vaultNotes } from "./sampleData";

const HOME = "C:\\Home\\Projects";
const minutes = (n: number) => NOW.valueOf() - n * 60_000;
const chatMeta = (id: string, title: string, ago: number) => ({ id, projectId: "p1", title, createdAt: minutes(ago + 20), updatedAt: minutes(ago), pinned: false, tier: "high", effort: "high", mode: "auto", lastEngine: "claude" });
const ledger = {};

const nebulaChat = {
  version: 1,
  id: "c1",
  messages: [
    { id: "m1", role: "user", blocks: [{ kind: "text", text: "The checkout total is wrong when a discount code is used. Find out why and fix it." }], createdAt: minutes(9) },
    {
      id: "m2",
      role: "assistant",
      engine: "claude",
      model: "claude-opus-5-6",
      blocks: [
        { kind: "tool", id: "t1", title: "Read src/cart/total.ts", toolKind: "read", status: "completed" },
        { kind: "tool", id: "t2", title: "Edit src/cart/total.ts", toolKind: "edit", status: "completed" },
        { kind: "tool", id: "t3", title: "npm test -- cart", toolKind: "execute", status: "completed", output: "14 passed" },
        { kind: "text", text: "The discount was taken off **after** tax, so the tax was too high.\n\n- `total.ts` now applies the discount first, then the tax.\n- I added a test for a 20% code, and all 14 cart tests pass." },
      ],
      createdAt: minutes(8),
    },
  ],
  tokens: ledger,
};

const diff = `@@ -12,7 +12,7 @@ export function total(cart: Cart) {
   const items = sum(cart.items);
-  const tax = items * cart.taxRate;
-  return items + tax - discount(items, cart.code);
+  const due = items - discount(items, cart.code);
+  return due + due * cart.taxRate;
 }
`;

const HOTKEYS = Object.fromEntries(Object.entries(DEFAULT_ACCELERATORS).map(([action, accelerator]) => [action, { accelerator, registered: true, error: null }]));

export const desktopSeed = {
  files: vaultNotes.map((n) => ({ path: n.path, mtime: n.mtime, size: n.raw.length, ctime: n.mtime, content: n.raw })),
  prompt: `PS ${HOME}\\shop> `,
  shell: "powershell.exe",
  says: {
    "git log --oneline -4": "\u001b[33m8f31c2a\u001b[0m fix(cart): take the discount off before tax\r\n\u001b[33m1d09b77\u001b[0m feat(cart): discount codes\r\n\u001b[33mc4e5a10\u001b[0m docs: how to run the shop\r\n\u001b[33m77ab3f9\u001b[0m chore: first commit\r\n",
    "npm test": "\r\n \u001b[42m\u001b[30m PASS \u001b[0m src/cart/total.test.ts \u001b[2m(14 tests)\u001b[0m\r\n \u001b[42m\u001b[30m PASS \u001b[0m src/cart/codes.test.ts \u001b[2m(6 tests)\u001b[0m\r\n\r\n \u001b[1mTests\u001b[0m  \u001b[32m20 passed\u001b[0m (20)\r\n \u001b[1mTime\u001b[0m   1.38s\r\n\r\n",
  } as Record<string, string>,
  answers: {
    get_global_shortcut: HOTKEYS,
    get_launch_at_login: true,
    taskbar_info: { supported: true, running: true, config: { enabled: true } },
    get_vault_status: { path: "C:\\Home\\Notes", available: true, watching: true, error: null },
    harness_env_status: { node: "24.4.0", claude: "2.1.358", dshVersion: "1.0.0", runtimeInstalled: true, keys: { nvidia: false, omniroute: false } },
    harness_get_config: { omnirouteBaseUrl: "http://localhost:20128/v1", omnirouteModel: "auto/coding", nimBaseUrl: "https://integrate.api.nvidia.com/v1", nimModels: { kimi: "", deepseek: "", nemotron: "" }, claudeModel: "claude-opus-5-6", projectsRoot: HOME, disabledMcp: [] },
    harness_state_load: JSON.stringify({ version: 1, projects: [{ id: "p1", name: "shop", path: `${HOME}\\shop`, createdAt: minutes(9000) }, { id: "p2", name: "notes-site", path: `${HOME}\\notes-site`, createdAt: minutes(20000) }], chats: [chatMeta("c1", "Fix the discount total", 8), chatMeta("c2", "Add discount codes", 1500), { ...chatMeta("c3", "Faster search page", 3000), projectId: "p2" }], tokens: ledger, projectTokens: {}, dailyTokens: {} }),
    harness_chat_load: JSON.stringify(nebulaChat),
    harness_git_status: [{ path: "src/cart/total.ts", status: "M", untracked: false }],
    harness_git_diff: diff,
    harness_discover: { servers: [], skillDirs: [] },
    github_inbox: [],
    github_repos: [],
    terminal_list: [],
  } as Record<string, unknown>,
  quiet: ["terminal_window", "terminal_close", "terminal_resize", "harness_state_save", "harness_chat_save", "harness_install_runtime", "portal_hide", "portal_prune", "portal_fade_out", "portal_show", "portal_unload", "update_tray_pomodoro", "diagnostics_append", "sidecar_ensure"],
};

export function installDesktop(seed: typeof desktopSeed) {
  type Handler = (event: { event: string; id: number; payload: unknown }) => void;
  const callbacks = new Map<number, Handler>();
  const listeners = new Map<string, number[]>();
  const asked = new Set<string>();
  const shells = new Map<number, { line: string; end: number; text: string }>();
  let next = 1;
  const emit = (event: string, payload: unknown) => listeners.get(event)?.forEach((id) => callbacks.get(id)?.({ event, id, payload }));
  const print = (id: number, data: string) => {
    const shell = shells.get(id)!;
    shell.end += data.length;
    shell.text += data;
    emit("terminal://output", { id, data, end: shell.end });
  };
  const info = (id: number) => ({ id, shell: seed.shell, scrollback: shells.get(id)!.text, scrollbackEnd: shells.get(id)!.end, exited: false });
  const commands: Record<string, (args: Record<string, never>) => unknown> = {
    "plugin:event|listen": ({ event, handler }) => {
      listeners.set(event, [...(listeners.get(event) ?? []), handler]);
      return handler;
    },
    "plugin:event|unlisten": ({ event, eventId }) => void listeners.set(event, (listeners.get(event) ?? []).filter((id) => id !== eventId)),
    "plugin:event|emit": () => null,
    list_vault: () => seed.files.map(({ content: _content, ...entry }) => entry),
    read_vault_file: ({ path }) => {
      const file = seed.files.find((f) => f.path === path);
      if (!file) throw { code: "notFound", message: "Note not found" };
      return file;
    },
    terminal_open: () => {
      const id = next++;
      shells.set(id, { line: "", end: seed.prompt.length, text: seed.prompt });
      return info(id);
    },
    terminal_list: () => [...shells.keys()].map((id) => ({ id, shell: seed.shell, exited: false })),
    terminal_attach: ({ id }) => info(id),
    terminal_write: ({ id, data }) => {
      const shell = shells.get(id)!;
      for (const key of data as string) {
        if (key !== "\r") {
          shell.line += key;
          print(id, key);
          continue;
        }
        print(id, `\r\n${seed.says[shell.line] ?? ""}${seed.prompt}`);
        shell.line = "";
      }
    },
  };
  Object.assign(window, {
    askedOfDesktop: asked,
    __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
    __TAURI_INTERNALS__: {
      metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
      transformCallback(callback: Handler) {
        const id = next++;
        callbacks.set(id, callback);
        return id;
      },
      unregisterCallback: (id: number) => callbacks.delete(id),
      convertFileSrc: (path: string) => path,
      async invoke(cmd: string, args: Record<string, never> = {}) {
        if (commands[cmd]) return commands[cmd](args);
        if (cmd in seed.answers) return seed.answers[cmd];
        if (seed.quiet.includes(cmd)) return null;
        asked.add(cmd);
        throw new Error("Not available in the sample app");
      },
    },
  });
}
