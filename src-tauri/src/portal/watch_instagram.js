(() => {
  if (window.top !== window || window.__lunaRead) return;
  const LIMIT = 220000;
  const WAIT = 30000;
  const MAX_FILM = 80_000_000;
  const MIN_WIDTH = 480;
  const MAX_SECONDS = 180;
  const RATE = 16000;
  const COLUMNS = 7;
  const WIDTH = 240;
  const HEIGHT = 427;
  const HOSTS = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/;
  const out = (window.__lunaRead = { state: "reading", posts: [], found: 0 });
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const get = (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(WAIT) });

  const walk = (value, seen) => {
    if (!value || typeof value !== "object") return;
    seen(value);
    for (const key in value) walk(value[key], seen);
  };

  const filmOf = async (code) => {
    const answer = await get(`/reel/${code}/`, { headers: { accept: "text/html" } });
    if (!answer.ok) return null;
    const doc = new DOMParser().parseFromString(await answer.text(), "text/html");
    const films = [];
    for (const script of doc.querySelectorAll('script[type="application/json"]')) {
      try {
        walk(JSON.parse(script.textContent), (v) => v.code === code && Array.isArray(v.video_versions) && films.push(...v.video_versions));
      } catch {
        continue;
      }
    }
    const sizes = films.filter((f) => typeof f?.url === "string").sort((a, b) => (a.width || 0) - (b.width || 0));
    return (sizes.find((f) => f.width >= MIN_WIDTH) ?? sizes.at(-1))?.url ?? null;
  };

  const download = async (url) => {
    const { protocol, hostname } = new URL(url);
    if (protocol !== "https:" || !HOSTS.test(hostname)) return null;
    const answer = await get(url, { credentials: "omit", redirect: "error" });
    if (!answer.ok || Number(answer.headers.get("content-length")) > MAX_FILM) return null;
    const film = await answer.blob();
    return film.size <= MAX_FILM ? film : null;
  };

  const event = (target, name) =>
    new Promise((done, fail) => {
      target.addEventListener(name, done, { once: true });
      target.addEventListener("error", () => fail(new Error("The video could not be read")), { once: true });
      setTimeout(() => fail(new Error("The video took too long")), 10000);
    });

  const timesOf = (length) => {
    const first = [0, 0.5, 1, 2, 3, 5, 8].filter((t) => t < length - 0.1);
    const from = first.at(-1);
    const rest = 2 * COLUMNS - first.length;
    const end = Math.max(from, length - 0.2);
    return [...first, ...Array.from({ length: rest }, (_, i) => from + ((end - from) * (i + 1)) / rest)];
  };

  const framesOf = async (film) => {
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "auto";
    video.src = URL.createObjectURL(film);
    try {
      await event(video, "loadeddata");
      const canvas = document.createElement("canvas");
      canvas.width = COLUMNS * WIDTH;
      canvas.height = 2 * HEIGHT;
      const draw = canvas.getContext("2d");
      const scale = Math.min(WIDTH / video.videoWidth, HEIGHT / video.videoHeight);
      for (const [i, at] of timesOf(video.duration).entries()) {
        if (Math.abs(video.currentTime - at) > 0.01) {
          const there = event(video, "seeked");
          video.currentTime = at;
          await there;
        }
        const [x, y] = [(i % COLUMNS) * WIDTH, Math.floor(i / COLUMNS) * HEIGHT];
        draw.drawImage(video, x, y, video.videoWidth * scale, video.videoHeight * scale);
        draw.fillStyle = "#000";
        draw.fillRect(x, y, 52, 20);
        draw.fillStyle = "#fff";
        draw.font = "14px sans-serif";
        draw.fillText(`${at.toFixed(1)} s`, x + 4, y + 15);
      }
      return { seconds: video.duration, frames: canvas.toDataURL("image/jpeg", 0.8) };
    } finally {
      URL.revokeObjectURL(video.src);
      video.removeAttribute("src");
      video.load();
    }
  };

  const soundOf = async (film) => {
    const decoded = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await film.arrayBuffer());
    const room = new OfflineAudioContext(1, Math.ceil(Math.min(decoded.duration, MAX_SECONDS) * RATE), RATE);
    const source = room.createBufferSource();
    source.buffer = decoded;
    source.connect(room.destination);
    source.start();
    const samples = Int16Array.from((await room.startRendering()).getChannelData(0), (v) => Math.max(-1, Math.min(1, v)) * 32767);
    return new Promise((done) => {
      const reader = new FileReader();
      reader.onload = () => done(reader.result.slice(reader.result.indexOf(",") + 1));
      reader.onerror = () => done(null);
      reader.readAsDataURL(new Blob([samples]));
    });
  };

  const run = async () => {
    const end = Date.now() + LIMIT;
    const code = window.__lunaCode;
    const url = await filmOf(code);
    const film = url && (await download(url));
    if (!film || Date.now() > end) return (out.state = "changed");
    const seen = await framesOf(film);
    out.posts = [{ code, ...seen, sound: await soundOf(film).catch(() => null) }];
    out.state = "done";
  };
  run().catch(() => (out.state = "changed"));
})();
