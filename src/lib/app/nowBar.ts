import { readText, writeText } from "@/lib/data/stored";

const KEY = "luna-now-bar";

export function nowBarExpected() {
  return readText(KEY) === "1";
}

export function rememberNowBar(shown: boolean) {
  writeText(KEY, shown ? "1" : null);
}
