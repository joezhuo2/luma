import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type Route } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { queryNotes } from "../src/lib/vaultCore";
import * as sample from "./fixtures/sampleData";

test.skip(!process.env.SCREENSHOTS, "Set SCREENSHOTS=1, or a list like home,vault (and E2E_BASE_URL if the dev server is not on 127.0.0.1:8080) to recapture the README images.");

test.use({ actionTimeout: 20_000 });

const SIZE = { width: 1400, height: 880 };
// Twice the pixels, so text stays sharp on dense screens and when a picture is opened.
const SCALE = 2;
const OUT = path.resolve("docs/images");

type Shot = { file: string; page: string; then?: (page: Page) => Promise<unknown> };

const settingsNav = (page: Page, name: string) => page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name, exact: true });
const settingsSection = (name: string) => (page: Page) => settingsNav(page, name).click();

// Observatory shots run in this order, each one starting from the view the previous one left.
const SHOTS: Shot[] = [
  { file: "home", page: "The Pulse" },
  { file: "engine", page: "The Engine" },
  { file: "horizon", page: "The Horizon" },
  { file: "orbit", page: "The Orbit" },
  { file: "vault", page: "The Vault" },
  { file: "ledger", page: "The Ledger" },
  { file: "courier", page: "The Courier" },
  { file: "voyage", page: "The Voyage" },
  {
    file: "signal",
    page: "The Signal",
    then: async (p) => {
      await p.getByRole("button", { name: "Past chats" }).click();
      await p.getByText("How did my last posts do?").first().click();
    },
  },
  { file: "signal-replies", page: "The Signal", then: async (p) => {
      await p.getByRole("tab", { name: /Replies/ }).click();
      await p.getByText("Theo").first().evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    } },
  { file: "atmosphere", page: "The Atmosphere" },
  { file: "observatory", page: "The Observatory" },
  { file: "deep-sky", page: "The Observatory", then: (p) => p.getByRole("tab", { name: "Deep Sky" }).click() },
  {
    file: "observatory-course",
    page: "The Observatory",
    then: async (p) => {
      await p.getByRole("tab", { name: "Topics" }).click();
      await p.getByRole("button", { name: /MATH201/ }).click();
      await p.getByRole("tab", { name: /Subtopics/ }).click();
      await p.getByRole("button", { name: "Taylor Series", exact: true }).click();
      // Opening the topic scrolls it into view; scroll back so the course header stays in the shot.
      await p.waitForTimeout(1500);
      await p.mouse.wheel(0, -2000);
    },
  },
  {
    file: "observatory-review",
    page: "The Observatory",
    then: async (p) => {
      await p.locator("header").getByRole("button", { name: "Review", exact: true }).click();
      await p.getByRole("button", { name: "Start questions" }).click();
      await p.getByRole("button", { name: "Show answer" }).click();
    },
  },
  { file: "archive", page: "The Archive", then: (p) => p.locator("button.obsidian-note", { hasText: "Website Redesign" }).click() },
  { file: "portal", page: "The Portal" },
  { file: "arcade", page: "The Arcade" },
  { file: "settings", page: "Settings", then: settingsSection("Packages") },
  { file: "settings-ai", page: "Settings", then: settingsSection("AI") },
  { file: "settings-assistant", page: "Settings", then: settingsSection("The assistant") },
];

const VERSION = JSON.parse(readFileSync("package.json", "utf8")).version as string;

// Public, non-personal data: Toronto's weather and fonts.
const PASS_HOSTS = [/(^|\.)weather\.gc\.ca$/, /(^|\.)fonts\.(googleapis|gstatic)\.com$/];

const SKELETONS = "main .skeleton-shimmer, main .animate-pulse, main [class*='skeleton']";

const storage: Record<string, string> = {
  "luna-privacy-mode": "false",
  "luna-theme": "default",
  "luna-flux-lines": "1",
  "luna-modules": JSON.stringify({ uninstalled: [] }),
  "luna-observatory": JSON.stringify(sample.observatorySettings),
  "luna-observatory-ask-chats": JSON.stringify([sample.signalChat]),
  "luna-posts-chat-last": JSON.stringify(sample.signalChat.id),
  "luna-assistant": JSON.stringify({ aiProvider: "claude", aiModel: "claude-opus-5-6", features: {} }),
  "luna-weather-city": "on-143",
  "luna-atmosphere-auto-locate": "0",
  "luna-onboarding-dismissed": "1",
  "luna-show-changelog": "false",
  "luna-last-version": VERSION,
  "luna:mail-connected": "1",
  "luna:calendar-connected": "1",
};

const notes = sample.vaultNotes.map(({ raw: _raw, ...note }) => note);

function json(route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) {
  return route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });
}

function compare(a: string, b: string): number {
  const [da, db] = [Date.parse(a), Date.parse(b)];
  if (a.includes("T") && !Number.isNaN(da) && !Number.isNaN(db)) return da - db;
  return a < b ? -1 : a > b ? 1 : 0;
}

const OPS: Record<string, (c: number) => boolean> = { eq: (c) => c === 0, gt: (c) => c > 0, gte: (c) => c >= 0, lt: (c) => c < 0, lte: (c) => c <= 0 };

interface DataQuery {
  table: string;
  op: string;
  filters?: { column: string; op: string; value: unknown }[];
  order?: { column: string; ascending: boolean };
  limit?: number;
}

function selectRows(rows: Record<string, unknown>[], query: DataQuery) {
  let out = [...rows];
  for (const { column, op, value } of query.filters ?? []) {
    out = out.filter((r) => OPS[op](compare(String(r[column] ?? ""), String(value))));
  }
  const { column, ascending } = query.order ?? { column: "", ascending: true };
  if (column) out.sort((a, b) => compare(String(a[column] ?? ""), String(b[column] ?? "")) * (ascending ? 1 : -1));
  return query.limit ? out.slice(0, query.limit) : out;
}

function api(route: Route, url: URL, blocked: string[]) {
  const p = url.pathname;
  const q = url.searchParams;
  const get = route.request().method() === "GET";
  if (get && p === "/api/session") return json(route, { token: "sample" });
  if (get && p === "/api/data/status") return json(route, { needsImport: false });
  if (p === "/api/data/query") {
    const query = route.request().postDataJSON() as DataQuery;
    return json(route, { data: query.op === "select" ? selectRows(sample.dataTables[query.table] ?? [], query) : null });
  }
  if (get && p === "/api/calendar/status") return json(route, sample.calendarStatus);
  if (get && p === "/api/calendar/calendars") return json(route, sample.calendarList);
  if (get && p === "/api/calendar/events") {
    const min = q.get("timeMin") ?? "";
    const max = q.get("timeMax") ?? "9999";
    return json(route, { events: sample.calendarEvents.filter((e) => compare(String(e.endISO), min) > 0 && compare(String(e.startISO), max) < 0) });
  }
  if (get && p === "/api/ai/status") return json(route, sample.aiStatus);
  if (get && p === "/api/ai/plans") return json(route, sample.aiPlans);
  if (p === "/api/ai/chat") return json(route, { text: sample.dayDraftText });
  if (get && p === "/api/plaid/status") return json(route, sample.bankStatus);
  if (p === "/api/plaid/sync") return json(route, { banks: [] });
  if (get && p === "/api/mail/messages") return json(route, sample.mailMessages());
  if (get && p === "/api/mail/status") return json(route, sample.mailStatus);
  if (get && p === "/api/mail/digest") return json(route, sample.mailDigest());
  if (get && p === "/api/obsidian/notes") {
    const one = q.get("path");
    if (one) {
      const note = notes.find((n) => n.path === one);
      return note ? json(route, note) : json(route, { error: "Note not found" }, 404);
    }
    const limit = Number.parseInt(q.get("limit") ?? "", 10);
    return json(route, queryNotes(notes, { q: q.get("q") ?? undefined, tag: q.get("tag") ?? undefined, limit: Number.isFinite(limit) ? limit : undefined }));
  }
  if (get && p === "/api/obsidian/raw") {
    const note = sample.vaultNotes.find((n) => n.path === q.get("path"));
    return note ? json(route, { path: note.path, content: note.raw, mtime: note.mtime }) : json(route, { error: "Note not found" }, 404);
  }
  if ((get && p === "/api/trades") || p === "/api/trades/sync") return json(route, sample.tradesData());
  blocked.push(`${route.request().method()} ${url.href}`);
  return route.abort();
}

async function sampleContext(browser: Browser, baseURL: string): Promise<{ context: BrowserContext; blocked: string[] }> {
  const context = await browser.newContext({
    baseURL,
    viewport: SIZE,
    deviceScaleFactor: SCALE,
    serviceWorkers: "block",
    locale: "en-US",
  });
  const blocked: string[] = [];
  const origin = new URL(baseURL).origin;
  // Allow-list routing: anything not mocked or known-public is aborted, so no real data can load.
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return url.pathname.startsWith("/api/") ? api(route, url, blocked) : route.continue();
    if (url.protocol.startsWith("http") && PASS_HOSTS.some((h) => h.test(url.hostname))) return route.continue();
    blocked.push(`${route.request().method()} ${url.href}`);
    return route.abort();
  });
  // A mid-morning clock, so the greeting, Today views and work-day capacity read like a working day.
  await context.clock.install({ time: sample.NOW });
  await context.addInitScript((seed) => {
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  }, storage);
  return { context, blocked };
}

async function settle(page: Page, pause = 1500) {
  await expect(page.locator("main")).not.toBeEmpty();
  const waiting = () =>
    page.locator(SKELETONS).evaluateAll((all) => all.filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; }).length);
  await expect.poll(waiting, { timeout: 20_000 }).toBe(0);
  await expect(page.getByRole("button", { name: /^sign in/i })).toHaveCount(0);
  await page.waitForTimeout(pause);
}

async function shoot(page: Page, shot: Shot, from: string | undefined, pause = 1500) {
  if (shot.page !== from) {
    // A dispatched click never hovers the sidebar, so it does not slide open in the shot.
    await page.locator("aside").getByRole("button", { name: shot.page }).dispatchEvent("click");
    await settle(page, 300);
  }
  await shot.then?.(page);
  await page.mouse.move(SIZE.width - 4, SIZE.height - 4);
  await settle(page, pause);
}

async function tour(page: Page, shots: Shot[], pause: number, each?: (shot: Shot) => Promise<void>) {
  let from: string | undefined = "The Pulse";
  for (const shot of shots) {
    await shoot(page, shot, from, pause);
    from = shot.page;
    await each?.(shot);
  }
}

async function boot(page: Page) {
  page.on("pageerror", (err) => console.log(`Page error: ${err.stack ?? err.message}`));
  await page.goto("/");
  await expect(page.locator("aside")).toBeVisible({ timeout: 30_000 });
  // Toasts (e.g. "reviews ready") are transient and would cover the bottom-right of every shot.
  await page.addStyleTag({ content: "[data-sonner-toaster] { display: none !important; }" });
  await settle(page, 2500);
}

const ffmpeg = (...args: string[]) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: "inherit" });

function report(blocked: string[]) {
  if (blocked.length) console.log(`Aborted unmocked requests:\n  ${[...new Set(blocked)].join("\n  ")}`);
}

test("README screenshots", async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const { context, blocked } = await sampleContext(browser, baseURL!);
  const page = await context.newPage();
  await boot(page);
  const only = process.env.SCREENSHOTS!.split(",");
  await tour(page, SHOTS.filter((s) => only[0] === "1" || only.includes(s.file)), 1500, async ({ file }) => {
    const png = test.info().outputPath(`${file}.png`);
    await page.screenshot({ path: png });
    ffmpeg("-i", png, "-c:v", "libwebp", "-quality", "90", "-compression_level", "6", path.join(OUT, "screenshots", `${file}.webp`));
  });
  await context.close();
  report(blocked);
});

// The tour is rendered one frame at a time: the page clock and every CSS or WAAPI animation
// move 16 ms per frame, so playback is an even 60 fps however slow the capture is.
const STEP = 16;

async function filmCrew(page: Page, file: string) {
  const cdp = await page.context().newCDPSession(page);
  const encoder = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "png", "-framerate", "60", "-i", "-", "-c:v", "libx264rgb", "-crf", "0", "-preset", "ultrafast", file], { stdio: ["pipe", "inherit", "inherit"] });
  await page.evaluate(() => {
    const cursor = document.createElement("div");
    cursor.id = "tour-cursor";
    cursor.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;filter:drop-shadow(0 2px 4px rgb(0 0 0 / .5))";
    cursor.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M4 2l15 11.5-6.7.8L16 22l-3 1.3-3.6-7.6L4 20z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    document.documentElement.append(cursor);
    const taken = new WeakSet<Animation>();
    Object.assign(window, {
      tourStep(ms: number) {
        for (const a of document.getAnimations()) {
          const now = Number(a.currentTime ?? 0);
          if (!taken.has(a)) {
            if (a.playState !== "running") continue;
            taken.add(a);
            a.pause();
            a.currentTime = now < 400 ? 0 : now;
            continue;
          }
          const end = Number(a.effect?.getComputedTiming().endTime ?? 0);
          if (now + ms * a.playbackRate >= end) a.finish();
          else a.currentTime = now + ms * a.playbackRate;
        }
      },
    });
  });
  await page.clock.pauseAt(new Date(sample.NOW.valueOf() + 10 * 60_000));

  const at = { x: SIZE.width * 0.62, y: SIZE.height * 0.55 };
  const frames = async (n: number, each?: (t: number) => Promise<unknown>) => {
    for (let i = 1; i <= n; i++) {
      await each?.(i / n);
      await page.clock.runFor(STEP);
      await page.evaluate(({ ms, x, y }) => {
        (window as unknown as { tourStep(ms: number): void }).tourStep(ms);
        document.getElementById("tour-cursor")!.style.transform = `translate(${x - 4}px, ${y - 2}px)`;
      }, { ms: STEP, ...at });
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true });
      if (!encoder.stdin.write(Buffer.from(data, "base64"))) await once(encoder.stdin, "drain");
    }
  };
  const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
  const move = async (x: number, y: number, n = 32) => {
    const from = { ...at };
    await frames(n, (t) => {
      at.x = from.x + (x - from.x) * ease(t);
      at.y = from.y + (y - from.y) * ease(t);
      return page.mouse.move(at.x, at.y);
    });
  };
  const click = async (target: Locator, dx?: number) => {
    const box = (await target.boundingBox())!;
    await move(box.x + (dx ?? box.width / 2), box.y + box.height / 2);
    await page.mouse.down();
    await frames(4);
    await page.mouse.up();
  };
  return {
    frames,
    click,
    async open(name: string, hold = 60) {
      await click(page.locator("aside").getByRole("button", { name }), 22);
      await frames(8);
      await move(SIZE.width * 0.62, SIZE.height * 0.55, 34);
      await frames(hold);
    },
    async scroll(distance: number, n = 60) {
      await page.evaluate(({ x, y }) => {
        let el = document.elementFromPoint(x, y);
        while (el && !(el.scrollHeight > el.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(el).overflowY) && el.clientHeight > 500)) el = el.parentElement;
        Object.assign(window, { tourScroller: el ?? document.scrollingElement, tourTop: (el ?? document.scrollingElement)!.scrollTop });
      }, at);
      await frames(n, (t) =>
        page.evaluate((by) => {
          const w = window as unknown as { tourScroller: Element; tourTop: number };
          w.tourScroller.scrollTop = w.tourTop + by;
        }, distance * ease(t)),
      );
    },
    async wrap() {
      encoder.stdin.end();
      await once(encoder, "close");
    },
  };
}

test("README tour", async ({ browser, baseURL }) => {
  // The taskbar and Luna Files are not web pages: `cargo test save_the_tour` films them first.
  test.skip(!process.env.TOUR_NATIVE, "Set TOUR_NATIVE to native.mkv, made by save_the_tour in src-taskbar.");
  test.setTimeout(1_800_000);
  const { context, blocked } = await sampleContext(browser, baseURL!);
  // The default backdrop draws in a worker, out of reach of the page clock; without this it draws on the page.
  await context.addInitScript(() => void delete (HTMLCanvasElement.prototype as Partial<HTMLCanvasElement>).transferControlToOffscreen);
  const page = await context.newPage();
  await boot(page);
  // Visit every page first, so the recording shows loaded pages, not lazy-load skeletons.
  const pages = SHOTS.filter((s, i) => SHOTS.findIndex((o) => o.page === s.page) === i);
  await tour(page, pages.map((s) => (s.page === "The Archive" ? s : { ...s, then: undefined })), 300);
  await shoot(page, SHOTS[0], "Settings", 300);

  const film = test.info().outputPath("tour.mkv");
  const { frames, click, open, scroll, wrap } = await filmCrew(page, film);
  await frames(60);
  for (const name of ["The Engine", "The Horizon", "The Orbit"]) await open(name);
  await open("The Vault", 36);
  await click(page.getByRole("combobox").filter({ hasText: "Last 3 months" }));
  await frames(20);
  await click(page.getByRole("option", { name: "This month" }));
  await frames(56);
  await scroll(620);
  await frames(30);
  await open("The Ledger", 34);
  await scroll(620);
  await frames(30);
  await open("The Courier", 44);
  await open("The Voyage", 50);
  await open("The Signal", 30);
  await click(page.getByRole("button", { name: "Past chats" }));
  await frames(16);
  await click(page.getByText("How did my last posts do?").first());
  await frames(56);
  await open("The Atmosphere");
  await open("The Observatory", 40);
  await click(page.getByRole("button", { name: /MATH201/ }));
  await frames(44);
  await click(page.getByRole("tab", { name: "Topics" }));
  await frames(50);
  await open("The Archive", 20);
  await click(page.locator("button.obsidian-note", { hasText: "Website Redesign" }));
  await frames(56);
  await open("The Portal", 44);
  await open("The Arcade", 44);
  await open("Settings", 24);
  await click(settingsNav(page, "AI"));
  await frames(56);
  await open("The Pulse", 40);
  await wrap();
  await context.close();

  const out = path.join(OUT, "luna-tour.avif");
  const native = process.env.TOUR_NATIVE!;
  const length = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", film]));
  ffmpeg(
    "-i", film, "-i", native,
    "-filter_complex", `[0]settb=AVTB,fps=60[a];[1]settb=AVTB,fps=60[b];[a][b]xfade=duration=0.5:offset=${(length - 0.5).toFixed(3)},scale=2100:1320:flags=lanczos`,
    "-c:v", "libsvtav1", "-preset", "4", "-crf", "30", "-pix_fmt", "yuv420p10le", "-svtav1-params", "tune=0", "-loop", "0", out,
  );
  report(blocked);
  expect(statSync(out).size, "tour over 10 MB").toBeLessThan(10 * 1024 * 1024);
});
