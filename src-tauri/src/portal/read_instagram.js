(() => {
  if (window.top !== window || window.__lunaRead) return;
  const LIMIT = 200000;
  const MAX_REELS = 60;
  const MAX_OPENED = 15;
  const MAX_OPENED_POSTS = 5;
  const COVER_WIDTH = 320;
  const WAIT = 10000;
  const COVER_HOSTS = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/;
  const out = (window.__lunaRead = { state: "reading", posts: [], found: 0 });
  const name = window.__lunaName.toLowerCase();
  const found = new Map();
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const count = (v) => (Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

  const add = (m) => {
    const owner = m.user?.username || m.owner?.username;
    if (owner && owner.toLowerCase() !== name) return;
    const id = String(m.pk || "").split("_")[0];
    if (!/^\d+$/.test(id) || !m.code) return;
    const old = found.get(id) || {};
    const post = m.media_type === undefined ? (old.post ?? null) : m.media_type === 1 || m.media_type === 8;
    const sizes = [...(m.image_versions2?.candidates ?? [])].sort((a, b) => a.width - b.width);
    const art = (sizes.find((c) => c.width >= COVER_WIDTH) ?? sizes.at(-1))?.url ?? old.art;
    const caption = m.caption?.text ?? old.caption;
    found.set(id, { ...old, id, code: m.code, post, art, caption, views: count(m.play_count) ?? count(m.view_count) ?? old.views ?? null, likes: m.like_and_view_counts_disabled ? null : count(m.like_count), comments: count(m.comment_count) });
  };
  const walk = (value, seen) => {
    if (!value || typeof value !== "object") return;
    seen(value);
    for (const key in value) walk(value[key], seen);
  };
  const still = (v) => (v.media_type === 1 || v.media_type === 8) && (v.user?.username || v.owner?.username);
  const reels = (v) => v.code && v.pk && (v.play_count !== undefined || v.view_count !== undefined || still(v)) && add(v);
  const read = (text, seen) => {
    try {
      walk(JSON.parse(text), seen);
    } catch {
      return;
    }
  };
  const readPage = (doc, seen) => doc.querySelectorAll('script[type="application/json"]').forEach((s) => read(s.textContent, seen));

  const watch = (url, body) => /\/(graphql|api\/v1)\b/.test(url) && read(typeof body === "string" ? body : JSON.stringify(body), reels);
  const ask = window.fetch;
  window.fetch = async (...args) => {
    const answer = await ask.apply(window, args);
    answer.clone().text().then((body) => watch(answer.url, body), () => {});
    return answer;
  };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.addEventListener("load", () => {
      if (this.responseType === "" || this.responseType === "text" || this.responseType === "json") watch(String(url), this.response);
    });
    return open.call(this, method, url, ...rest);
  };

  const get = (url, options) => ask.call(window, url, { ...options, signal: AbortSignal.timeout(WAIT) });

  const lengthOf = (dash) => {
    const m = /mediaPresentationDuration="PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?"/.exec(dash || "");
    return m ? Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0) : null;
  };
  const say = (edges, reel) => {
    const nodes = edges.map((e) => e?.node).filter((n) => n && n.pk && typeof n.text === "string" && n.user?.username);
    const answered = new Set(nodes.filter((n) => n.user.username.toLowerCase() === name && n.parent_comment_id).map((n) => String(n.parent_comment_id)));
    for (const n of nodes) {
      const from = n.user.username;
      if (from.toLowerCase() === name) continue;
      reel.said.push({ id: String(n.pk), from: `@${from}`, text: n.text, at: count(n.created_at) || 0, answered: answered.has(String(n.pk)) });
    }
  };
  const openReel = async (reel) => {
    const answer = await get(`/${name}/${reel.post ? "p" : "reel"}/${reel.code}/`, { headers: { accept: "text/html" } });
    if (!answer.ok) return false;
    const doc = new DOMParser().parseFromString(await answer.text(), "text/html");
    let film = null;
    let short = null;
    const comments = [];
    readPage(doc, (v) => {
      if (v.code === reel.code && v.video_dash_manifest !== undefined) film ??= v;
      else if (v.code === reel.code && v.media_type !== undefined && !short?.caption) short = v;
      if (Array.isArray(v.comments_connection?.edges)) comments.push(...v.comments_connection.edges);
    });
    const told = /on Instagram: "([\s\S]*)"\s*$/.exec(doc.querySelector('meta[property="og:title"]')?.content || "")?.[1];
    film ??= short;
    if (!film && told === undefined) return false;
    if (film?.media_type !== undefined) reel.post = film.media_type === 1 || film.media_type === 8;
    reel.text = film?.caption?.text ?? told ?? "";
    reel.seconds = lengthOf(film?.video_dash_manifest);
    reel.location = film?.location?.name || null;
    reel.with = (film?.coauthor_producers || []).map((u) => u?.username).filter(Boolean).map((u) => `@${u}`);
    reel.ai = film ? !!film.ai_label_info : null;
    reel.said = [];
    say(comments, reel);
    return true;
  };

  const shrink = async (url) => {
    const { protocol, hostname } = new URL(url);
    if (protocol !== "https:" || !COVER_HOSTS.test(hostname)) return null;
    const answer = await get(url, { credentials: "omit", redirect: "error" });
    if (!answer.ok) return null;
    const image = await createImageBitmap(await answer.blob());
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(COVER_WIDTH, image.width);
    canvas.height = Math.round((image.height * canvas.width) / image.width);
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.8);
  };

  const signedOut = () => /^\/(accounts|challenge)\//.test(location.pathname);
  const run = async () => {
    const end = Date.now() + LIMIT;
    let last = "";
    for (let still = 0; still < (found.size ? 3 : 10) && found.size < MAX_REELS && Date.now() < end; ) {
      if (signedOut()) return (out.state = "signed-out");
      readPage(document, reels);
      out.found = found.size;
      window.scrollTo(0, document.documentElement.scrollHeight);
      await sleep(1200);
      const now = `${found.size} ${document.documentElement.scrollHeight}`;
      still = now === last ? still + 1 : 0;
      last = now;
    }
    const grid = await get(`/${name}/`, { headers: { accept: "text/html" } })
      .then((answer) => (answer.ok ? answer.text() : ""))
      .catch(() => "");
    readPage(new DOMParser().parseFromString(grid, "text/html"), reels);
    const all = [...found.values()].sort((a, b) => (BigInt(b.id) > BigInt(a.id) ? 1 : -1)).slice(0, MAX_REELS);
    for (const reel of [...all.filter((r) => !r.post).slice(0, MAX_OPENED), ...all.filter((r) => r.post).slice(0, MAX_OPENED_POSTS)]) {
      if (Date.now() > end) break;
      if (!(await openReel(reel).catch(() => false))) break;
      await sleep(600);
    }
    for (const reel of all) {
      reel.cover = reel.art && Date.now() < end ? await shrink(reel.art).catch(() => null) : null;
      if (reel.post) reel.text ??= reel.caption;
      delete reel.art;
      delete reel.caption;
    }
    out.posts = all;
    out.state = all.length ? "done" : "changed";
  };
  const start = () => run().catch(() => (out.state = "changed"));
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
