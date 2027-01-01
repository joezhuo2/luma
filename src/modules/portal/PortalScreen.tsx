import type { ReactNode, RefObject } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";

export function PortalFailure({ name, message, onRetry }: { name: string; message: string; onRetry: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <AlertTriangle className="h-8 w-8 text-destructive" />
      <h3 className="text-base font-semibold">Could not open {name}</h3>
      <p className="max-w-md text-xs text-white/55 [overflow-wrap:anywhere]">{message}</p>
      <button type="button" className="portal-pill" onClick={onRetry}>
        <RotateCw className="w-4 h-4" /> Try again
      </button>
    </div>
  );
}

export function PortalScreen({ hostRef, appId, children }: { hostRef: RefObject<HTMLDivElement>; appId: string | undefined; children: ReactNode }) {
  return (
    <div className="portal-frame flex-1 min-h-0 mx-2 mb-2">
      {/* The webview is a plain rectangle, so it goes on the inner screen,
          inset far enough that its square corners clear the rounded ring. */}
      <div className="portal-host h-full w-full">
        <div ref={hostRef} className="portal-screen h-full w-full overflow-hidden">
          <div key={appId ?? "none"} className="portal-fade h-full">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
