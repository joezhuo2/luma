(() => {
  if (window.top !== window || window.__lumaRead) return;
  const LIMIT = 200000;
  const POST = '[data-urn*="urn:li:activity:"], [data-id*="urn:li:activity:"]';
  const out = (window.__lumaRead = { state: "reading", posts: [] });
  const found = new Map();
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

  const number = (text) => {
    const m = /^([\d.,\s]*\d)\s*([KM]?)$/i.exec((text || "").trim());
    if (!m) return null;
    const big = m[2] ? (m[2].toUpperCase() === "K" ? 1000 : 1000000) : 0;
    return big ? Math.round(Number(m[1].replace(",", ".")) * big) : Number(m[1].replace(/\D/g, ""));
  };
  const near = (text, word) => number(new RegExp(`(\\d[\\d.,]*\\s?[KM]?)\\s+${word}s?\\b`, "i").exec(text)?.[1]);
  const written = (el) => {
    const copy = el.cloneNode(true);
    copy.querySelectorAll("button, .visually-hidden").forEach((e) => e.remove());
    copy.querySelectorAll("br").forEach((e) => e.replaceWith("\n"));
    return copy.textContent.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  };

  const collect = () => {
    const me = decodeURIComponent(/^\/in\/([^/]+)/.exec(location.pathname)?.[1] || "").toLowerCase();
    for (const el of document.querySelectorAll(POST)) {
      if (el.parentElement?.closest(POST)) continue;
      const id = /urn:li:activity:(\d+)/.exec(`${el.getAttribute("data-urn")} ${el.getAttribute("data-id")}`)[1];
      const why = el.querySelector(".update-components-header, .feed-shared-header")?.textContent || "";
      if (/\b(reposted|commented|replied|likes?|loves|supports|celebrates|finds)\b/i.test(why)) continue;
      const actor = el.querySelector('.update-components-actor a[href*="/in/"], [class*="actor"] a[href*="/in/"]');
      const who = actor && decodeURIComponent(/\/in\/([^/?#]+)/.exec(actor.getAttribute("href"))?.[1] || "").toLowerCase();
      if (who && me && me !== "me" && !who.startsWith("acoa") && who !== me) continue;
      const box = el.querySelector(".update-components-text, .feed-shared-update-v2__description, .feed-shared-inline-show-more-text");
      const text = box ? written(box) : "";
      const all = (el.textContent || "").replace(/\s+/g, " ");
      const labels = [...el.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label")).join(" \n ");
      const before = found.get(id);
      const keep = (now, old) => now ?? old ?? null;
      found.set(id, {
        id,
        text: before && before.text.length > text.length ? before.text : text,
        views: keep(near(all, "impression"), before?.views),
        likes: keep(number(el.querySelector(".social-details-social-counts__reactions-count")?.textContent) ?? near(labels, "reaction"), before?.likes),
        comments: keep(near(labels, "comment") ?? near(all, "comment"), before?.comments),
      });
    }
  };

  const signedOut = () => /^\/(login|uas|authwall|checkpoint|signup)/.test(location.pathname);
  const run = async () => {
    if (signedOut()) return (out.state = "signed-out");
    const end = Date.now() + LIMIT;
    let last = "";
    for (let still = 0; still < (found.size ? 5 : 15) && Date.now() < end; ) {
      collect();
      const posts = document.querySelectorAll(POST);
      posts[posts.length - 1]?.scrollIntoView({ block: "end" });
      window.scrollTo(0, document.documentElement.scrollHeight);
      document.querySelector("button.scaffold-finite-scroll__load-button")?.click();
      await sleep(1200);
      if (signedOut()) return (out.state = "signed-out");
      const now = `${found.size} ${document.documentElement.scrollHeight}`;
      still = now === last ? still + 1 : 0;
      last = now;
    }
    collect();
    out.posts = [...found.values()];
    out.state = "done";
  };
  const start = () => run().catch(() => (out.state = "changed"));
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
