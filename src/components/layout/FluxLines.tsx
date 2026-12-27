import { useEffect, useRef, useState } from "react";
import { useAppActivity } from "@/lib/appActivity";
import { onBackdropFpsChange } from "@/lib/frameLoop";
import { backdropFps } from "@/lib/perfSettings";
import { createFluxRenderer, type FluxMessage } from "./fluxRenderer";

const MAX_FPS = 30;
const MAX_DPR = 1.5;

export default function FluxLines() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wakeRef = useRef<() => void>(() => undefined);
  const [onMain, setOnMain] = useState(false);
  const sizeRef = useRef<() => void>(() => undefined);
  const { visible, resting, backdropStill } = useAppActivity();
  const activity = useRef({ visible, resting, backdropStill });
  activity.current = { visible, resting, backdropStill };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let send: ((message: FluxMessage) => void) | null;
    let worker: Worker | undefined;
    if (!onMain && typeof Worker !== "undefined" && "transferControlToOffscreen" in canvas) {
      try {
        const offscreen = canvas.transferControlToOffscreen();
        const started = new Worker(new URL("./fluxWorker.ts", import.meta.url), { type: "module" });
        started.onerror = started.onmessage = () => setOnMain(true);
        started.postMessage({ type: "init", canvas: offscreen }, [offscreen]);
        worker = started;
        send = (message) => started.postMessage(message);
      } catch {
        worker?.terminate();
        setOnMain(true);
        return;
      }
    } else {
      send = createFluxRenderer(canvas);
    }
    if (!send) return;
    const post = send;

    const wake = () => post({ type: "wake", shown: activity.current.visible, still: activity.current.backdropStill, fps: backdropFps(MAX_FPS) });
    wakeRef.current = wake;
    const unsubscribeFps = onBackdropFpsChange(MAX_FPS, wake);

    const resize = () => {
      if (activity.current.resting) return post({ type: "size", width: 1, height: 1, scale: 1 });
      const ratio = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
      post({ type: "size", width, height: Math.max(1, Math.round(canvas.clientHeight * ratio)), scale: width / Math.max(1, canvas.clientWidth) });
    };
    sizeRef.current = resize;
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    wake();

    return () => {
      wakeRef.current = () => undefined;
      sizeRef.current = () => undefined;
      unsubscribeFps();
      observer.disconnect();
      post({ type: "dispose" });
      worker?.terminate();
    };
  }, [onMain]);

  useEffect(() => {
    wakeRef.current();
  }, [visible, backdropStill]);

  useEffect(() => {
    sizeRef.current();
  }, [resting]);

  return <canvas key={onMain ? "main" : "worker"} ref={canvasRef} aria-hidden="true" className="fixed inset-0 -z-10 h-full w-full pointer-events-none" />;
}
