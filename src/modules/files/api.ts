import { call } from "@/modules/taskbar/api";

export const FILES_CHANGED_EVENT = "files://changed";

export interface FilesConfig {
  enabled: boolean;
  tone: "system" | "dark" | "light";
  calm: boolean;
  hidden: boolean;
  extensions: boolean;
}

export interface FilesInfo {
  supported: boolean;
  failed: boolean;
  config: FilesConfig;
}

const TONES: readonly FilesConfig["tone"][] = ["system", "dark", "light"];

function read(info: Omit<FilesInfo, "config"> & { config: Record<string, unknown> }): FilesInfo {
  const { enabled, tone, calm, hidden, extensions } = info.config;
  return {
    ...info,
    config: {
      enabled: enabled === true,
      tone: TONES.find((t) => t === tone) ?? "system",
      calm: calm === true,
      hidden: hidden === true,
      extensions: extensions !== false,
    },
  };
}

type Raw = Parameters<typeof read>[0];

export const filesApi = {
  info: async () => read(await call<Raw>("files_info")),
  set: async (changes: Partial<FilesConfig>) => read(await call<Raw>("files_set", { changes })),
  open: () => call<void>("files_open"),
};
