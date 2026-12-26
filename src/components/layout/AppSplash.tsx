/**
 * Full-window "Luna / Loading…" splash. index.html shows the same markup
 * (and holds the `boot-*` styles) before the bundle loads; this keeps it
 * on screen while the saved session is restored, so start-up goes from splash
 * straight to the app with no blank frame.
 */
export default function AppSplash({ status = "Loading…" }: { status?: string }) {
  return (
    <div className="boot-splash boot-scene" role="status" aria-label="Loading Luna">
      <div className="boot-splash-panel boot-glass">
        <LunaIcon />
        <h1 className="boot-splash-title">Luna</h1>
        <div className="boot-splash-bar" />
        <p className="boot-splash-status">{status}</p>
      </div>
    </div>
  );
}

/** The Luna star, for splash and sign-in screens. */
export function LunaIcon({ className = "boot-splash-gem" }: { className?: string }) {
  return <img src="/luna-icon.png" alt="" aria-hidden="true" draggable={false} className={className} />;
}
