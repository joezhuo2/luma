import "./lib/legacy";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "./lite.css";
import CommandBox from "./components/CommandBox";
import { installGlobalErrorHandlers } from "./lib/diagnostics";
import { readTheme, THEME_KEY } from "./lib/themeSettings";

installGlobalErrorHandlers();

const showTheme = () => {
  document.documentElement.dataset.theme = readTheme();
};
showTheme();
window.addEventListener("storage", (e) => e.key === THEME_KEY && showTheme());

createRoot(document.getElementById("root")!).render(<CommandBox />);
