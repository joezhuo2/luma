import "./lib/native/legacy";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
// Self-hosted: the desktop CSP blocks Google Fonts, so a CDN link would
// silently fall back to the system font in built apps.
import "@fontsource-variable/inter";
// The typeface of the Nebula's CLI panes, bundled rather than taken from the machine so the
// packaged app renders it whether or not Windows Terminal is installed. Only
// the subsets a shell actually draws: latin, latin-ext, and symbols2, which
// holds the box-drawing block (U+2500-259F) that TUIs use for borders.
import "@fontsource/cascadia-mono/latin-400.css";
import "@fontsource/cascadia-mono/latin-700.css";
import "@fontsource/cascadia-mono/latin-ext-400.css";
import "@fontsource/cascadia-mono/latin-ext-700.css";
import "@fontsource/cascadia-mono/symbols2-400.css";
import "@fontsource/cascadia-mono/symbols2-700.css";
import "./index.css";
import { initTrayBridge } from "./lib/native/tray";
import { initNotificationBridges } from "./lib/app/notifications";
import { ambient } from "./lib/app/ambient";
import { startAppActivity } from "./lib/app/appActivity";
import { installLook } from "./lib/settings/look";
import { installMotionSpeed } from "./lib/settings/lookMotion";
import { installGlobalErrorHandlers } from "./lib/native/diagnostics";
import { installButtonFx } from "./lib/motion/buttonFx";
import { installSmoothScroll } from "./lib/motion/smoothScrollAll";
import { installCardGlow } from "./lib/motion/cardGlow";
import { startSlowAnimations } from "./lib/motion/slowAnimations";

// First, so errors thrown while the rest starts up are logged too.
installGlobalErrorHandlers();

// Outside React: the Pomodoro store and tray outlive every view and sign-in.
initTrayBridge();
// Pomodoro phase and Portal unread toasts, for the same reason.
initNotificationBridges();
ambient.init();
// Pauses animation and polling while the window is hidden.
startAppActivity();
installLook();
installMotionSpeed();
installButtonFx();
installSmoothScroll();
installCardGlow();
startSlowAnimations();

createRoot(document.getElementById("root")!).render(<App />);
