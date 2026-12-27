import { call } from "@/modules/taskbar/api";
import { readMenu, savedMenu, type MenuItem } from "./menu";

export const FILES_CHANGED_EVENT = "files://changed";
export const FILES_ACTION_EVENT = "files://action";

export interface FilesConfig {
  enabled: boolean;
  tone: "system" | "dark" | "light";
  calm: boolean;
  hidden: boolean;
  extensions: boolean;
  menu: MenuItem[];
}

export interface FilesInfo {
  supported: boolean;
  failed: boolean;
  config: FilesConfig;
}

const TONES: readonly FilesConfig["tone"][] = ["system", "dark", "light"];

function read(info: Omit<FilesInfo, "config"> & { config: Record<string, unknown> }): FilesInfo {
  const { enabled, tone, calm, hidden, extensions, menu } = info.config;
  return {
    ...info,
    config: {
      enabled: enabled === true,
      tone: TONES.find((t) => t === tone) ?? "system",
      calm: calm === true,
      hidden: hidden === true,
      extensions: extensions !== false,
      menu: readMenu(menu),
    },
  };
}

type Raw = Parameters<typeof read>[0];

export const filesApi = {
  info: async () => read(await call<Raw>("files_info")),
  set: async (changes: Partial<Omit<FilesConfig, "menu">>) => read(await call<Raw>("files_set", { changes })),
  setMenu: async (menu: MenuItem[] | null) => read(await call<Raw>("files_set", { changes: { menu: menu && savedMenu(menu) } })),
  open: () => call<void>("files_open"),
};
