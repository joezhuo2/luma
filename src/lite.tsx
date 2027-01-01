import "./lib/native/legacy";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "./lite.css";
import CommandBox from "./components/CommandBox";
import { installGlobalErrorHandlers } from "./lib/native/diagnostics";
import { installLook } from "./lib/settings/look";
import { installMotionSpeed } from "./lib/settings/lookMotion";
import { readTheme, THEME_KEY } from "./lib/settings/themeSettings";

installGlobalErrorHandlers();
installLook();
installMotionSpeed();

const showTheme = () => {
  document.documentElement.dataset.theme = readTheme();
};
showTheme();
window.addEventListener("storage", (e) => e.key === THEME_KEY && showTheme());

createRoot(document.getElementById("root")!).render(<CommandBox />);
