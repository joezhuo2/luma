const KEY = "luna-now-bar";

export function nowBarExpected() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function rememberNowBar(shown: boolean) {
  try {
    if (shown) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    return;
  }
}
