import { useCallback, useEffect, useRef, useState } from "react";
import { OneBox } from "@/components/OneBox";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BOX_BROWSER_EVENT, BOX_OPEN_EVENT, BOX_RUN_EVENT, BOX_STATE_EVENT, BOX_STOP_EVENT, BOX_UNDO_EVENT, boxBusy, type BoxState } from "@/lib/ai/oneBox";
import { readUnloadCommandBox } from "@/lib/settings/perfSettings";

const WIDTH = 640;
const MAX_HEIGHT = 620;
const MARGIN = 32;
const FIRST_ANSWER_MS = 5000;

async function hideWindow() {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const win = getCurrentWindow();
  await (readUnloadCommandBox() ? win.destroy() : win.hide());
}

const send = (event: string, payload?: unknown) => import("@tauri-apps/api/event").then(({ emitTo }) => emitTo("main", event, payload));

/** The whole page of the desktop box window (src-tauri/src/command_box.rs). */
export default function CommandBox() {
  const [state, setState] = useState<BoxState | null>(null);
  const [visit, setVisit] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const id = useRef(0);
  const timer = useRef<number>();
  const busy = useRef(false);
  busy.current = boxBusy(state);

  useEffect(() => {
    let gone = false;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const off = await listen<{ id: number; state: BoxState }>(BOX_STATE_EVENT, ({ payload }) => {
        if (payload.id !== id.current) return;
        window.clearTimeout(timer.current);
        setState(payload.state);
      });
      if (gone) off();
      else unlisten = off;
    });

    // The window is reused: what was finished before it hid is cleared when it comes back.
    let hiddenAt = 0;
    const onFocus = () => {
      if (hiddenAt && Date.now() - hiddenAt > 60_000 && !busy.current) setState(null);
      setVisit((v) => v + 1);
    };
    const onBlur = () => {
      hiddenAt = Date.now();
      if (readUnloadCommandBox() && !busy.current) void hideWindow();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      gone = true;
      unlisten?.();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      window.clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    if (visit) body.current?.querySelector("textarea")?.focus();
  }, [visit]);

  useEffect(() => {
    const el = body.current;
    if (!el) return;
    let last = 0;
    const observer = new ResizeObserver(() => {
      const height = Math.min(MAX_HEIGHT, Math.ceil(el.getBoundingClientRect().height) + 2) + MARGIN * 2;
      if (height === last) return;
      last = height;
      void Promise.all([import("@tauri-apps/api/window"), import("@tauri-apps/api/dpi")]).then(([{ getCurrentWindow }, { LogicalSize }]) => getCurrentWindow().setSize(new LogicalSize(WIDTH + MARGIN * 2, height)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const begin = useCallback((event: string, payload: object) => {
    id.current += 1;
    window.clearTimeout(timer.current);
    setState({ phase: "working", text: "Sending" });
    void send(event, { id: id.current, ...payload });
    timer.current = window.setTimeout(() => setState({ phase: "failed", message: "Luna did not answer. Open it, then try again." }), FIRST_ANSWER_MS);
  }, []);

  return (
    <div className="search-overlay h-screen" style={{ padding: MARGIN }} onMouseDown={(e) => e.target === e.currentTarget && void hideWindow()}>
      <div className="search-overlay-panel search-overlay-window scrollbar-thin max-h-full overflow-y-auto rounded-xl">
        <TooltipProvider>
          <div ref={body}>
            <OneBox
              state={state}
              onRun={(run) => begin(BOX_RUN_EVENT, run)}
              onUndo={() => begin(BOX_UNDO_EVENT, {})}
              onStop={() => {
                window.clearTimeout(timer.current);
                void send(BOX_STOP_EVENT);
                id.current += 1;
                setState(null);
              }}
              onOpen={(target) => {
                void send(BOX_OPEN_EVENT, target);
                void hideWindow();
              }}
              onClose={() => void hideWindow()}
              onBrowser={(ask, allow) => void send(BOX_BROWSER_EVENT, { id: ask, allow })}
            />
          </div>
        </TooltipProvider>
      </div>
    </div>
  );
}
