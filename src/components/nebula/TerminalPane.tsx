import { useEffect, useRef } from "react";
import type { Terminal } from "@xterm/xterm";
import { pressed } from "@/lib/keymap";
import { TerminalHub, TerminalStream, attachTerminal, resizeTerminal, restartTerminal, writeTerminal } from "@/lib/terminalNative";
import { look } from "@/lib/look";

const DIM = "\x1b[2m";
const RED = "\x1b[31m";
const RESET = "\x1b[0m";

/** Size a shell starts at before its view has measured itself. */
const DEFAULT_COLS = 80;
const DEFAULT_ROWS = 24;

const PANE_KEYS: [string, TabShortcut][] = [
  ["nebula.paneNew", "new"],
  ["nebula.paneClose", "close"],
  ["nebula.paneNext", "next"],
  ["nebula.panePrevious", "previous"],
];

/** Windows Terminal's defaults: Cascadia Mono at 12pt (16px). */
const fontFamily = () => `${look.getState().app.mono ? `"${look.getState().app.mono}", ` : ""}"Cascadia Mono", "Cascadia Code", Consolas, "Courier New", monospace`;
const FONT_SIZE = 16;

/**
 * Cascadia Mono is bundled as a webfont (src/main.tsx), so it is not
 * guaranteed to be ready the moment a pane mounts. xterm measures the
 * character cell once, inside `open()`, and keeps those metrics for the life
 * of the terminal: opening early measures the fallback face and the whole grid
 * stays in it. Under `dev:desktop` the font is already warm by the time anyone
 * reaches the tab, which is why only packaged builds showed the wrong
 * typeface. Awaiting the face removes the race in both.
 *
 * Shared across panes, and never rejects — a font that will not load should
 * leave the terminal usable in the fallback rather than blank.
 */
let fontReady: Promise<unknown> | null = null;
function loadTerminalFont(): Promise<unknown> {
  if (!fontReady) {
    const fonts = typeof document === "undefined" ? undefined : document.fonts;
    fontReady = fonts
      ? Promise.all([fonts.load(`${FONT_SIZE}px ${fontFamily()}`), fonts.load(`bold ${FONT_SIZE}px ${fontFamily()}`)]).catch(() => undefined)
      : Promise.resolve(undefined);
  }
  return fontReady;
}

function errorText(err: unknown) {
  return err instanceof Error ? err.message : String(err);
}

interface Tab {
  /** Stable across Refresh, which gives the session a new id. */
  key: string;
  id: number;
  shell: string;
  exited: boolean;
}

interface PaneHandle {
  refresh(): Promise<void>;
  size(): { cols: number; rows: number };
}

type TabShortcut = "new" | "close" | "next" | "previous";

interface PaneProps {
  tab: Tab;
  /** Takes keyboard input. Panes off screen are hidden by the page. */
  focused: boolean;
  hub: TerminalHub;
  onChange(key: string, patch: Partial<Tab>): void;
  onShortcut(shortcut: TabShortcut): void;
  register(key: string, handle: PaneHandle | null): void;
}

export function TerminalPane({ tab, focused, hub, onChange, onShortcut, register }: PaneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const streamRef = useRef<TerminalStream | null>(null);
  // Read once on mount; Refresh changes the id afterwards through the stream.
  const initialId = useRef(tab.id);
  const activeRef = useRef(focused);
  const callbacks = useRef({ onChange, onShortcut });
  callbacks.current = { onChange, onShortcut };

  useEffect(() => {
    activeRef.current = focused;
    if (focused) termRef.current?.focus();
  }, [focused]);

  useEffect(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;
    const key = tab.key;
    let disposed = false;
    const cleanups: (() => void)[] = [];
    const sessionId = () => streamRef.current?.sessionId ?? initialId.current;

    (async () => {
      // Loaded here so the web bundle and other views never pull in xterm.
      const [{ Terminal }, { FitAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
        import("@xterm/xterm/css/xterm.css"),
      ]);
      if (disposed) return;

      await loadTerminalFont();
      if (disposed) return;

      const term = new Terminal({
        allowTransparency: true,
        cursorBlink: true,
        fontFamily: fontFamily(),
        fontSize: FONT_SIZE,
        fontWeight: "normal",
        scrollback: 5000,
        theme: {
          background: "#00000000",
          foreground: "#e5e5e5",
          cursor: "#fafafa",
          selectionBackground: "#ffffff40",
        },
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(container);
      if (container.clientWidth > 0 && container.clientHeight > 0) fit.fit();
      termRef.current = term;
      cleanups.push(() => term.dispose());

      // Ctrl+C copies when text is selected (otherwise it interrupts the
      // command), Ctrl+V pastes through the browser instead of sending ^V, and
      // the pane shortcuts in keymaps/nebula.ts manage tabs.
      term.attachCustomKeyEventHandler((e) => {
        if (e.type !== "keydown") return true;
        const shortcut = PANE_KEYS.find(([id]) => pressed(id, e))?.[1];
        if (shortcut) {
          e.preventDefault();
          callbacks.current.onShortcut(shortcut);
          return false;
        }
        if (!e.ctrlKey || e.altKey) return true;
        if (e.code === "KeyC" && (e.shiftKey || term.hasSelection())) {
          navigator.clipboard?.writeText(term.getSelection()).catch(() => {});
          term.clearSelection();
          return false;
        }
        return e.code !== "KeyV";
      });

      const stream = new TerminalStream({
        write: (data) => term.write(data),
        exit: (code) => {
          callbacks.current.onChange(key, { exited: true });
          const detail = code === null ? "" : ` with code ${code}`;
          term.write(`\r\n${DIM}[shell exited${detail}. Press Refresh to start a new one.]${RESET}\r\n`);
        },
      });
      streamRef.current = stream;
      cleanups.push(() => hub.release(stream));

      const input = term.onData((data) => void writeTerminal(sessionId(), data).catch(() => {}));
      const resize = term.onResize(({ cols, rows }) => void resizeTerminal(sessionId(), cols, rows).catch(() => {}));
      cleanups.push(() => input.dispose(), () => resize.dispose());

      // Hidden panes measure 0×0; they fit again when shown.
      const observer = new ResizeObserver(() => {
        if (container.clientWidth > 0 && container.clientHeight > 0) fit.fit();
      });
      observer.observe(container);
      cleanups.push(() => observer.disconnect());

      register(key, {
        size: () => ({ cols: term.cols, rows: term.rows }),
        refresh: async () => {
          const oldId = sessionId();
          hub.forget(oldId);
          term.reset();
          term.write(`${DIM}Restarting with a fresh PATH…${RESET}\r\n`);
          try {
            const info = await restartTerminal(oldId, term.cols, term.rows);
            if (disposed) return;
            hub.attach(stream, info);
            callbacks.current.onChange(key, { id: info.id, shell: info.shell, exited: info.exited });
          } catch (err) {
            if (!disposed) term.write(`${RED}Could not start the shell: ${errorText(err)}${RESET}\r\n`);
          } finally {
            if (!disposed && activeRef.current) term.focus();
          }
        },
      });
      cleanups.push(() => register(key, null));

      try {
        const info = await attachTerminal(initialId.current, term.cols, term.rows);
        if (disposed) return;
        hub.attach(stream, info);
        callbacks.current.onChange(key, { shell: info.shell, exited: info.exited });
        if (activeRef.current) term.focus();
      } catch (err) {
        if (!disposed) term.write(`${RED}Could not attach to the shell: ${errorText(err)}${RESET}\r\n`);
      }
    })();

    return () => {
      disposed = true;
      cleanups.reverse().forEach((fn) => fn());
      termRef.current = null;
      streamRef.current = null;
    };
  }, [hub, register, tab.key]);

  return <div ref={containerRef} className="h-full w-full" />;
}
