export const AMAZON = /(^|\.)amazon\.(com|ca|co\.uk|de|fr|it|es|nl|se|pl|ie|com\.au|com\.mx|com\.br|co\.jp|in|com\.be)$/;
const AMAZON_ID = /\/(?:dp|gp\/product|gp\/aw\/d|d)\/([A-Z0-9]{10})(?=[/?]|$)/i;
const TRACKING = /^(utm_\w+|gclid|fbclid|msclkid|mc_[ce]id|igshid|srsltid|ref_)$/i;

export function tidyLink(link: string | URL): string {
  const url = new URL(link);
  const id = AMAZON.test(url.hostname) && AMAZON_ID.exec(url.pathname)?.[1];
  if (id) return `${url.origin}/dp/${id.toUpperCase()}`;
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  url.hash = "";
  return url.href;
}

function parts(link: string) {
  const url = new URL(tidyLink(link));
  return { page: url.host.replace(/^www\./, "") + url.pathname.replace(/\/+$/, ""), params: url.searchParams };
}

export function linkKey(link: string): string {
  const { page, params } = parts(link);
  params.sort();
  return `${page}?${params}`;
}

export function sameProduct(asked: string, landed: string): boolean {
  const from = parts(asked);
  const to = parts(landed);
  return from.page === to.page && [...from.params].every(([key, value]) => to.params.getAll(key).includes(value));
}
