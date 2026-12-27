import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type Route } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { queryNotes } from "../src/lib/vaultCore";
import { desktopSeed, installDesktop } from "./fixtures/desktop";
import * as sample from "./fixtures/sampleData";

test.skip(!process.env.SCREENSHOTS, "Set SCREENSHOTS=1, or a list like home,vault (and E2E_BASE_URL if the dev server is not on 127.0.0.1:8080) to recapture the README images.");
test.describe.configure({ mode: "parallel" });

test.use({ actionTimeout: 20_000 });

const SIZE = { width: 1400, height: 880 };
// Twice the pixels, so text stays sharp on dense screens and when a picture is opened.
const SCALE = 2;
const OUT = path.resolve("docs/images");

type Shot = { file: string; page: string; then?: (page: Page) => Promise<unknown> };

const settingsNav = (page: Page, name: string) => page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name, exact: true });
const settingsSection = (name: string) => (page: Page) => settingsNav(page, name).click();

const typeInTerminal = async (page: Page) => {
  await page.locator(".xterm").first().click();
  for (const line of ["git log --oneline -4", "npm test"]) {
    await page.keyboard.type(line);
    await page.keyboard.press("Enter");
  }
};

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
  { file: "nebula", page: "The Nebula", then: (p) => p.getByText("Fix the discount total").first().click() },
  { file: "terminal", page: "Terminal", then: typeInTerminal },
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

async function sampleContext(browser: Browser, baseURL: string, viewport = SIZE, deviceScaleFactor = SCALE): Promise<{ context: BrowserContext; blocked: string[] }> {
  const context = await browser.newContext({
    baseURL,
    viewport,
    deviceScaleFactor,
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
  await context.addInitScript(installDesktop, desktopSeed);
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
    ffmpeg("-i", png, "-c:v", "libwebp", "-quality", "90", "-compression_level", "6", path.join(process.env.SHOTS_OUT ?? path.join(OUT, "screenshots"), `${file}.webp`));
  });
  console.log(`Unanswered desktop calls: ${await page.evaluate(() => [...(window as unknown as { askedOfDesktop: Set<string> }).askedOfDesktop].join(" "))}`);
  await context.close();
  report(blocked);
});

// The tour is rendered one frame at a time: the page clock and every CSS or WAAPI animation
// move 16 ms per frame, so playback is an even 60 fps however slow the capture is.
const STEP = 16;
const DESK = { width: 2100, height: 1320 };
const INSIDE = { x: 60, y: 66, width: 1980, height: 1146 };
const FILM = { width: 1400, height: 810 };
const BLEND = 0.3;
const TOUR = process.env.TOUR_DIR ?? "";
const KEEP = Number(process.env.TOUR_TRIAL ?? 1);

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

  const REST = { x: FILM.width * 0.62, y: FILM.height * 0.55 };
  const at = { ...REST };
  let taken = 0;
  const frames = async (n: number, each?: (t: number) => Promise<unknown>) => {
    for (let i = 1; i <= n; i++) {
      await each?.(i / n);
      await page.clock.runFor(STEP);
      await page.evaluate(({ ms, x, y }) => {
        (window as unknown as { tourStep(ms: number): void }).tourStep(ms);
        document.getElementById("tour-cursor")!.style.transform = `translate(${x - 4}px, ${y - 2}px)`;
      }, { ms: STEP, ...at });
      if (taken++ % KEEP) continue;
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
    page,
    frames,
    click,
    async type(text: string, each = 4) {
      for (const key of text) {
        await page.keyboard.type(key);
        await frames(each);
      }
    },
    async open(name: string, hold = 60) {
      await click(page.locator("aside").getByRole("button", { name }), 22);
      await frames(8);
      await move(REST.x, REST.y, 34);
      await frames(hold);
    },
    async scroll(distance: number, n = 60) {
      await page.evaluate(({ x, y }) => {
        let el = document.elementFromPoint(x, y);
        while (el && !(el.scrollHeight > el.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(el).overflowY) && el.clientHeight > 400)) el = el.parentElement;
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

type Crew = Awaited<ReturnType<typeof filmCrew>>;

const PARTS: { pages: string[]; play: (crew: Crew) => Promise<unknown> }[] = [
  {
    pages: ["The Pulse", "The Engine", "The Horizon", "The Orbit", "The Vault"],
    async play({ page, frames, click, open, scroll, type }) {
      await frames(70);
      await scroll(420);
      await frames(40);
      await scroll(-420, 40);
      await open("The Engine", 50);
      await click(page.getByRole("button", { name: "Board", exact: true }));
      await frames(70);
      await open("The Horizon", 40);
      await click(page.getByRole("button", { name: "Week", exact: true }));
      await frames(70);
      await open("The Orbit", 50);
      await scroll(620);
      await frames(50);
      await page.keyboard.press("Control+k");
      await frames(30);
      await type("vault", 6);
      await frames(40);
      await page.keyboard.press("Enter");
      await frames(40);
    },
  },
  {
    pages: ["The Vault", "The Ledger", "The Courier", "The Voyage", "The Signal", "The Atmosphere"],
    async play({ page, frames, click, open, scroll }) {
      await frames(20);
      await click(page.getByRole("combobox").filter({ hasText: "Last 3 months" }));
      await frames(20);
      await click(page.getByRole("option", { name: "This month" }));
      await frames(56);
      await scroll(620);
      await frames(46);
      await open("The Ledger", 40);
      await scroll(620);
      await frames(46);
      await open("The Courier", 70);
      await open("The Voyage", 70);
      await open("The Signal", 40);
      await click(page.getByRole("button", { name: "Past chats" }));
      await frames(16);
      await click(page.getByText("How did my last posts do?").first());
      await frames(80);
      await open("The Atmosphere", 20);
    },
  },
  {
    pages: ["The Atmosphere", "The Observatory", "The Archive", "The Nebula"],
    async play({ page, frames, click, open, scroll, type }) {
      await frames(40);
      await scroll(560);
      await frames(40);
      await open("The Observatory", 50);
      await click(page.getByRole("tab", { name: "Deep Sky" }));
      await frames(80);
      await click(page.getByRole("tab", { name: "Topics" }));
      await frames(20);
      await click(page.getByRole("button", { name: /MATH201/ }));
      await frames(60);
      await click(page.locator("header").getByRole("button", { name: "Review", exact: true }));
      await frames(24);
      await click(page.getByRole("button", { name: "Start questions" }));
      await frames(40);
      await click(page.getByRole("button", { name: "Show answer" }));
      await frames(70);
      await open("The Archive", 30);
      await click(page.getByPlaceholder("Search the vault…"));
      await type("website");
      await frames(30);
      await click(page.getByText("Website Redesign", { exact: true }).first());
      await frames(70);
      await open("The Nebula", 20);
    },
  },
  {
    pages: ["The Nebula", "Terminal", "The Portal", "The Arcade", "Settings", "The Pulse"],
    async play({ page, frames, click, open, type }) {
      await frames(20);
      await click(page.getByText("Fix the discount total").first());
      await frames(110);
      await open("Terminal", 20);
      await click(page.locator(".xterm").first());
      await type("npm test");
      await page.keyboard.press("Enter");
      await frames(70);
      await open("The Portal", 60);
      await open("The Arcade", 50);
      await open("Settings", 24);
      await click(settingsNav(page, "AI"));
      await frames(60);
      await click(settingsNav(page, "Taskbar"));
      await frames(50);
      await open("The Pulse", 50);
    },
  },
];

PARTS.forEach(({ pages, play }, i) => {
  test(`README tour, part ${i + 1}`, async ({ browser, baseURL }) => {
    test.skip(!TOUR, "Set TOUR_DIR to the folder with native.mkv and desk.png, made by save_the_tour in src-taskbar.");
    test.setTimeout(1_800_000);
    const { context, blocked } = await sampleContext(browser, baseURL!, FILM, INSIDE.width / FILM.width);
    await context.addInitScript(() => void delete (HTMLCanvasElement.prototype as Partial<HTMLCanvasElement>).transferControlToOffscreen);
    const page = await context.newPage();
    await boot(page);
    for (const name of [...pages.slice(1), pages[0]]) await shoot(page, { file: "", page: name }, undefined, 300);
    const crew = await filmCrew(page, path.join(TOUR, `part-${i + 1}.mkv`));
    await play(crew);
    await crew.wrap();
    await context.close();
    report(blocked);
  });
});

test("README tour, joined", async ({ page }) => {
  test.skip(!process.env.TOUR_JOIN, "Set TOUR_JOIN=1 once every part and native.mkv are in TOUR_DIR.");
  test.setTimeout(1_800_000);
  const inTour = (name: string) => path.join(TOUR, name);
  const url = (file: string, type: string) => `data:${type};base64,${readFileSync(file).toString("base64")}`;
  const frame = await page.evaluate(
    async ({ desk, icon, size, inside }) => {
      const load = async (src: string) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return image;
      };
      const c = Object.assign(document.createElement("canvas"), size).getContext("2d")!;
      const bar = 48;
      const box = [inside.x, inside.y - bar, inside.width, inside.height + bar] as const;
      const shape = (r: number) => {
        c.beginPath();
        c.roundRect(...box, r);
      };
      c.drawImage(await load(desk), 0, 0, size.width, size.height);
      c.save();
      c.shadowColor = "rgb(0 0 0 / .6)";
      c.shadowBlur = 60;
      c.shadowOffsetY = 16;
      c.fillStyle = "#1b1b1d";
      shape(14);
      c.fill();
      c.restore();
      c.save();
      shape(14);
      c.clip();
      c.globalCompositeOperation = "destination-out";
      c.fillRect(inside.x, inside.y, inside.width, inside.height);
      c.restore();
      c.strokeStyle = "rgb(255 255 255 / .16)";
      c.lineWidth = 1.5;
      shape(14);
      c.stroke();
      const middle = inside.y - bar / 2;
      c.drawImage(await load(icon), inside.x + 18, middle - 12, 24, 24);
      c.fillStyle = "#fff";
      c.textBaseline = "middle";
      c.font = "18px 'Segoe UI Variable Text', 'Segoe UI'";
      c.fillText("Luna", inside.x + 54, middle + 1);
      c.font = "15px 'Segoe Fluent Icons'";
      c.textAlign = "center";
      ["\uE8BB", "\uE922", "\uE921"].forEach((glyph, i) => c.fillText(glyph, inside.x + inside.width - 35 - i * 69, middle + 1));
      return c.canvas.toDataURL("image/png");
    },
    { desk: url(inTour("desk.png"), "image/png"), icon: url("src-tauri/icons/128x128.png", "image/png"), size: DESK, inside: INSIDE },
  );
  writeFileSync(inTour("frame.png"), Buffer.from(frame.split(",")[1], "base64"));

  const parts = PARTS.map((_, i) => inTour(`part-${i + 1}.mkv`));
  const length = (file: string) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]));
  const joins: string[] = [];
  let end = length(parts[0]);
  parts.slice(1).forEach((file, i) => {
    joins.push(`[${i ? `j${i}` : "p0"}][p${i + 1}]xfade=duration=${BLEND}:offset=${(end - BLEND).toFixed(3)}[j${i + 1}]`);
    end += length(file) - BLEND;
  });
  const out = process.env.TOUR_OUT ?? path.join(OUT, "luna-tour.avif");
  const native = parts.length;
  ffmpeg(
    ...[...parts, inTour("native.mkv")].flatMap((file) => ["-i", file]),
    "-loop", "1", "-framerate", "60", "-i", inTour("frame.png"),
    "-filter_complex", [
      ...parts.map((_, i) => `[${i}]settb=AVTB,fps=60,scale=${INSIDE.width}:${INSIDE.height},setsar=1,format=gbrp[p${i}]`),
      ...joins,
      `[j${parts.length - 1}]pad=${DESK.width}:${DESK.height}:${INSIDE.x}:${INSIDE.y}[app]`,
      `[app][${native + 1}]overlay=shortest=1:format=gbrp,settb=AVTB,fps=60,format=gbrp[a]`,
      `[${native}]settb=AVTB,fps=60,scale=${DESK.width}:${DESK.height}:flags=lanczos,setsar=1,format=gbrp[b]`,
      `[a][b]xfade=duration=0.5:offset=${(end - 0.5).toFixed(3)}`,
    ].join(";"),
    "-c:v", "libsvtav1", "-preset", process.env.TOUR_PRESET ?? "4", "-crf", process.env.TOUR_CRF ?? "39", "-pix_fmt", "yuv420p10le", "-svtav1-params", "tune=0", "-loop", "0", out,
  );
  console.log(`${(statSync(out).size / 1e6).toFixed(1)} MB, ${length(out)} s`);
  expect(statSync(out).size, "tour over 10 MB").toBeLessThan(10 * 1024 * 1024);
});
