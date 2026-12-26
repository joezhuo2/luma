(() => {
  if (window.top !== window || window.__lunaRead) return;
  const LIMIT = 200000;
  const out = (window.__lunaRead = { state: "reading", posts: [], found: 0 });
  const comments = window.__lunaWant === "comments";
  const replies = window.__lunaWant === "replies";
  const REPLY_DAYS = 30;
  const MAX_REPLIES = 200;
  const found = new Map();
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const until = async (check, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) {
      const got = check();
      if (got) return got;
    }
    return null;
  };

  const number = (v) => (v === undefined || v === null || !Number.isFinite(Number(v)) ? null : Number(v));
  const add = (tweet) => {
    const old = tweet.legacy;
    const id = tweet.rest_id || old.id_str;
    const user = tweet.core?.user_results?.result;
    const author = user?.core?.screen_name || user?.legacy?.screen_name || "";
    if (!id || !author) return;
    const long = tweet.note_tweet?.note_tweet_results?.result;
    let text = long?.text || old.full_text;
    for (const link of [...(old.entities?.urls || []), ...(long?.entity_set?.urls || [])]) if (link.url && link.expanded_url) text = text.split(link.url).join(link.expanded_url);
    for (const media of old.entities?.media || []) if (media.url) text = text.split(media.url).join("");
    text = text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();
    const reply = !!old.in_reply_to_status_id_str;
    const to = old.in_reply_to_screen_name || "";
    const skip = !!old.retweeted_status_result || /^RT @/.test(old.full_text) || reply !== (comments || replies) || (comments && to.toLowerCase() === author.toLowerCase());
    const about = replies ? old.conversation_id_str || old.in_reply_to_status_id_str : old.in_reply_to_status_id_str;
    found.set(id, { id, author: author.toLowerCase(), skip, from: replies ? `@${author}` : undefined, parent: reply && about ? `status:${about}` : undefined, text, to: to ? `@${to}` : null, views: number(tweet.views?.count), likes: number(old.favorite_count), comments: number(old.reply_count) });
  };
  const walk = (value) => {
    if (!value || typeof value !== "object") return;
    if (typeof value.legacy?.full_text === "string") add(value);
    for (const key in value) walk(value[key]);
  };
  const take = (url, body) => {
    if (!/\/graphql\//.test(url)) return;
    try {
      walk(typeof body === "string" ? JSON.parse(body) : body);
    } catch {
      return;
    }
  };

  const ask = window.fetch;
  if (ask) {
    window.fetch = async (...args) => {
      const answer = await ask.apply(window, args);
      if (/\/graphql\//.test(answer.url)) answer.clone().text().then((body) => take(answer.url, body), () => {});
      return answer;
    };
  }
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.addEventListener("load", () => {
      if (this.responseType === "" || this.responseType === "text" || this.responseType === "json") take(String(url), this.response);
    });
    return open.call(this, method, url, ...rest);
  };

  const signedOut = () => /^\/(login|logout|account|i\/flow)/.test(location.pathname) || !!document.querySelector('[data-testid="loginButton"]');
  const run = async () => {
    const end = Date.now() + LIMIT;
    let link = null;
    await until(() => (link = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]')) || signedOut(), 20000);
    if (!link) return (out.state = "signed-out");
    const me = link.getAttribute("href").split("/").filter(Boolean).pop().toLowerCase();
    const mine = () => [...found.values()].filter((p) => !p.skip && (replies ? p.author !== me && p.to?.toLowerCase() === `@${me}` : p.author === me));
    if (replies) {
      const since = new Date(Date.now() - REPLY_DAYS * 86400000).toISOString().slice(0, 10);
      if (location.pathname !== "/search") return location.assign(`/search?q=${encodeURIComponent(`to:${me} since:${since}`)}&f=live`);
    } else {
      link.click();
      if (!(await until(() => location.pathname.toLowerCase() === `/${me}`, 10000))) return (out.state = "changed");
    }
    if (comments) {
      const tab = await until(() => [...document.querySelectorAll('a[href$="/with_replies"]')].find((a) => a.getAttribute("href").toLowerCase() === `/${me}/with_replies`), 12000);
      if (!tab) return (out.state = "changed");
      tab.click();
    }
    await until(() => (out.found = mine().length), 12000);
    let last = "";
    for (let still = 0; still < 5 && Date.now() < end && !(replies && mine().length >= MAX_REPLIES); ) {
      window.scrollTo(0, document.documentElement.scrollHeight);
      await sleep(1200);
      out.found = mine().length;
      const now = `${found.size} ${document.documentElement.scrollHeight}`;
      still = now === last ? still + 1 : 0;
      last = now;
    }
    out.posts = mine().map(({ id, text, to, from, parent, views, likes, comments }) => ({ id, text, to, from, parent, views, likes, comments }));
    out.state = "done";
  };
  const start = () => run().catch(() => (out.state = "changed"));
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
