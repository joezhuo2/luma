(() => {
  if (window.top !== window || window.__lunaRead) return;
  const LIMIT = 200000;
  const POST = '[data-urn*="urn:li:activity:"], [data-id*="urn:li:activity:"]';
  const TEXT = '[data-testid="expandable-text-box"], .update-components-text, .feed-shared-update-v2__description, .feed-shared-inline-show-more-text, .comments-comment-item__main-content';
  const MORE = '[data-testid="expandable-text-button"]';
  const COMMENT = '[componentkey^="replaceableComment_urn:li:comment:"], [id^="replaceableComment_urn:li:comment:"], article[data-id^="urn:li:comment:"]';
  const comments = window.__lunaWant === "comments";
  const replies = window.__lunaWant === "replies";
  const MAX_CARDS = 10;
  const PEOPLE = 'a[href*="/in/"], a[href*="/company/"], a[href*="/school/"]';
  const cards = new Map();
  const out = (window.__lunaRead = { state: "reading", posts: [], found: 0 });
  const found = new Map();
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

  const number = (text) => {
    const m = /^([\d.,\s]*\d)\s*([KM]?)$/i.exec((text || "").trim());
    if (!m) return null;
    const big = m[2] ? (m[2].toUpperCase() === "K" ? 1000 : 1000000) : 0;
    return big ? Math.round(Number(m[1].replace(",", ".")) * big) : Number(m[1].replace(/\D/g, ""));
  };
  const near = (text, word) => number(new RegExp(`(\\d[\\d.,]*\\s?[KM]?)\\s+${word}s?\\b`, "i").exec(text)?.[1]);
  const words = (el) => {
    const all = [];
    for (const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); walk.nextNode(); ) all.push(walk.currentNode.data.trim());
    return all.filter(Boolean).join(" ").replace(/\s+/g, " ");
  };
  const labelsOf = (el) => [...el.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label")).join(" \n ");
  const commentsOn = (el) =>
    number([...el.querySelectorAll('button[aria-label="Comment"]')].find((b) => !b.closest(COMMENT))?.textContent) ?? near(labelsOf(el), "comment") ?? near(words(el), "comment");
  const slugOf = (link) => decodeURIComponent(/\/(?:in|company|school)\/([^/?#]+)/.exec(link?.getAttribute("href") || "")?.[1] || "").toLowerCase();
  const me = () => decodeURIComponent(/^\/in\/([^/]+)/.exec(location.pathname)?.[1] || "").toLowerCase();
  const opened = new WeakSet();
  const openText = (el) => {
    for (const more of el.querySelectorAll(MORE)) {
      if (opened.has(more)) continue;
      opened.add(more);
      more.click();
    }
  };
  const written = (el) => {
    const copy = el.cloneNode(true);
    copy.querySelectorAll(`button, .visually-hidden, ${MORE}`).forEach((e) => e.remove());
    copy.querySelectorAll("br").forEach((e) => e.replaceWith("\n"));
    copy.querySelectorAll("p, div").forEach((e) => e.append("\n"));
    return copy.textContent.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  };

  const keep = (id, next) => {
    const old = found.get(id) || {};
    const text = old.text && old.text.length > next.text.length ? old.text : next.text;
    found.set(id, { ...next, id, text, to: next.to || old.to || null, views: next.views ?? old.views ?? null, likes: next.likes ?? old.likes ?? null, comments: next.comments ?? old.comments ?? null });
  };
  const keepPost = (id, el) => {
    cards.set(id, el);
    openText(el);
    const box = el.querySelector(TEXT);
    const [all, labels] = [words(el), labelsOf(el)];
    keep(id, {
      text: box ? written(box) : "",
      views: near(all, "impression"),
      likes: number(el.querySelector(".social-details-social-counts__reactions-count")?.textContent) ?? near(labels, "reaction") ?? near(all, "reaction"),
      comments: commentsOn(el),
    });
  };
  const collectPosts = () => {
    for (const el of document.querySelectorAll(POST)) {
      if (el.parentElement?.closest(POST)) continue;
      const id = /urn:li:activity:(\d+)/.exec(`${el.getAttribute("data-urn")} ${el.getAttribute("data-id")}`)[1];
      const why = el.querySelector(".update-components-header, .feed-shared-header")?.textContent || "";
      if (/\b(reposted|commented|replied|likes?|loves|supports|celebrates|finds)\b/i.test(why)) continue;
      const who = slugOf(el.querySelector('.update-components-actor a[href*="/in/"], [class*="actor"] a[href*="/in/"]'));
      if (who && me() && me() !== "me" && !who.startsWith("acoa") && who !== me()) continue;
      keepPost(id, el);
    }
    for (const link of document.querySelectorAll('a[href*="/analytics/post-summary/"]')) {
      const id = /activity:(\d+)/.exec(decodeURIComponent(link.getAttribute("href")))?.[1];
      if (!id || link.closest(POST)) continue;
      let card = link.closest('[componentkey^="expanded"]') || link.closest('[role="listitem"]');
      for (let up = link.parentElement; !card && up && up !== document.body; up = up.parentElement) if (up.querySelector(TEXT)) card = up;
      if (card) keepPost(id, card);
    }
  };
  const commentUrn = (el) => /comment:\((?:urn:li:)?(activity|ugcPost):(\d+),(\d+)\)/.exec(decodeURIComponent(el.getAttribute("componentkey") || el.id || el.getAttribute("data-id")));
  const collectComments = () => {
    for (const el of document.querySelectorAll(COMMENT)) {
      const urn = commentUrn(el);
      if (!urn) continue;
      const own = (e) => e.closest(COMMENT) === el;
      const who = slugOf([...el.querySelectorAll('a[href*="/in/"]')].find(own));
      if (who !== me() && !/•\s*You\b/.test(words(el).slice(0, 300))) continue;
      openText(el);
      const box = [...el.querySelectorAll(TEXT)].find(own);
      const text = box ? written(box) : "";
      if (!text) continue;
      const card = el.closest('[componentkey^="expanded"], [role="listitem"], [data-urn*="urn:li:activity:"]');
      const author = card && [...card.querySelectorAll('a[href*="/in/"], a[href*="/company/"], a[href*="/school/"]')].find((a) => !a.closest(COMMENT) && slugOf(a) !== who && slugOf(a) !== me() && words(a));
      const labels = labelsOf(el);
      keep(urn[3], { text, parent: `${urn[1]}:${urn[2]}`, to: author ? words(author).split(" • ")[0].slice(0, 80) : null, views: near(words(el), "impression"), likes: near(labels, "reaction"), comments: null });
    }
  };
  const nameOf = (el, own) => {
    const link = [...el.querySelectorAll(PEOPLE)].find((a) => own(a) && words(a));
    return link ? words(link).split(/ • |,? Open to work\b|,? Hiring\b| (?:Verified|Premium) Profile\b| Following\b| (?:1st|2nd|3rd\+?)(?= |$)| [\d,.]+[KM]? followers\b/)[0].trim().replace(/^(.+) \1$/, "$1").slice(0, 80) : "";
  };
  const ownWords = (el) => {
    const copy = el.cloneNode(true);
    copy.querySelectorAll(COMMENT).forEach((e) => e.remove());
    return words(copy);
  };
  const isMine = (el, own) => slugOf([...el.querySelectorAll(PEOPLE)].find(own)) === me() || /•\s*You\b/.test(ownWords(el).slice(0, 300));
  const readReplies = (card) => {
    const thread = [...card.querySelectorAll(COMMENT)].flatMap((el) => {
      const urn = commentUrn(el);
      const own = (e) => e.closest(COMMENT) === el;
      if (!urn) return [];
      openText(el);
      const box = [...el.querySelectorAll(TEXT)].find(own);
      return [{ id: urn[3], parent: `${urn[1]}:${urn[2]}`, el, mine: isMine(el, own), who: slugOf([...el.querySelectorAll(PEOPLE)].find(own)), from: nameOf(el, own), text: box ? written(box) : "" }];
    });
    const answered = new Set();
    const left = (c) => (c.el.querySelector(PEOPLE) || c.el).getBoundingClientRect().x;
    const edge = Math.min(...thread.map(left));
    const isReply = (c) => left(c) > edge + 8 || c.el.parentElement?.closest(COMMENT);
    thread.forEach((c, i) => {
      const start = thread.findLastIndex((t, j) => j <= i && !isReply(t));
      const above = isReply(c) ? thread.slice(Math.max(start, 0), i).filter((t) => !t.mine) : [];
      const named = [...c.el.querySelectorAll(PEOPLE)].filter((a) => a.closest(COMMENT) === c.el && !a.getAttribute("href").includes("/recent-activity/")).map(slugOf).filter((slug) => slug !== c.who);
      if (!c.mine) return named.includes(me()) && above.filter((t) => t.who === c.who).forEach((t) => answered.add(t.id));
      const to = above.filter((t) => named.includes(t.who));
      (to.length ? to : above.slice(-1)).forEach((t) => answered.add(t.id));
    });
    for (const { id, parent, el, mine, from, text } of thread) if (!mine && text) keep(id, { text, parent, from, answered: answered.has(id), views: null, likes: near(labelsOf(el), "reaction"), comments: null });
  };
  const openReplies = async (end) => {
    for (const card of [...cards.values()].slice(0, MAX_CARDS)) {
      if (Date.now() > end) return;
      const buttons = () => [...card.querySelectorAll('button, [role="button"]')].filter((b) => !b.closest(COMMENT));
      const called = (b) => `${b.getAttribute("aria-label") || ""} ${b.textContent || ""}`.trim();
      if (!commentsOn(card)) continue;
      card.scrollIntoView({ block: "center" });
      if (!card.querySelector(COMMENT)) (buttons().find((b) => /^\d[\d.,]*\s*[KM]?\s+comments?\b/i.test(called(b))) || buttons().find((b) => /^comment\b/i.test(called(b))))?.click();
      for (let i = 0; i < 16 && !card.querySelector(COMMENT); i++) await sleep(500);
      const shown = () => card.querySelectorAll(COMMENT).length;
      for (let i = 0; i < 8 && Date.now() < end; i++) {
        const more = [...card.querySelectorAll("button")].filter((b) => /^(load|show|see|view) (more|previous)( comments| replies)|^(load|show|see|view) \d+ (more |previous )?repl/i.test(b.textContent.trim()));
        if (!more.length) break;
        const before = shown();
        more.forEach((b) => b.click());
        for (let w = 0; w < 12 && shown() === before; w++) await sleep(500);
        await sleep(600);
      }
      readReplies(card);
      out.found = found.size;
    }
  };
  const collect = () => {
    if (comments) collectComments();
    else collectPosts();
    out.found = replies ? 0 : found.size;
  };

  const signedOut = () => /^\/(login|uas|authwall|checkpoint|signup)/.test(location.pathname);
  const run = async () => {
    if (signedOut()) return (out.state = "signed-out");
    const end = Date.now() + LIMIT;
    let last = "";
    for (let still = 0; still < (found.size ? 5 : 15) && Date.now() < end && !(replies && cards.size >= MAX_CARDS); ) {
      collect();
      const seen = document.querySelectorAll(`${POST}, [componentkey^="expanded"], ${COMMENT}`);
      seen[seen.length - 1]?.scrollIntoView({ block: "end" });
      window.scrollTo(0, document.documentElement.scrollHeight);
      (document.querySelector("button.scaffold-finite-scroll__load-button") || [...document.querySelectorAll("button")].find((b) => /^show more results$/i.test(b.textContent.trim())))?.click();
      await sleep(1200);
      if (signedOut()) return (out.state = "signed-out");
      const now = `${found.size} ${document.documentElement.scrollHeight}`;
      still = now === last ? still + 1 : 0;
      last = now;
    }
    collect();
    if (replies) {
      found.clear();
      await openReplies(end);
    }
    out.posts = [...found.values()];
    out.state = "done";
  };
  const start = () => run().catch(() => (out.state = "changed"));
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
