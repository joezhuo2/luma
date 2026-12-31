import type { JobStatus, MailCategory, MailExtras, MailSubscription, OrderStatus, SubscriptionKind, SubscriptionPeriod } from "./types";

export interface ClassifyInput {
  from: string;
  fromAddress: string;
  subject: string;
  snippet: string;
  text?: string;
}

export interface Classification extends MailExtras {
  category: MailCategory | null;
  confident: boolean;
}

type RuledCategory = Exclude<MailCategory, "subscription">;
const CATEGORIES: RuledCategory[] = ["bill", "job", "order", "security"];
const STRONG = 3;

const ATS_LABELS = new Set([
  "greenhouse",
  "greenhouse-mail",
  "lever",
  "workday",
  "myworkday",
  "myworkdayjobs",
  "ashbyhq",
  "smartrecruiters",
  "icims",
]);
const JOB_BOARD_LABELS = new Set(["linkedin", "indeed", "glassdoor", "ziprecruiter", "joinhandshake", "wellfound", "dice", "monster"]);
const PERSONAL_DOMAINS = new Set(["gmail", "googlemail", "outlook", "hotmail", "live", "yahoo", "icloud", "proton", "protonmail"]);

const MARKETING = [
  /\bjob alerts?\b/,
  /\bjobs? (you may|you might|for you|matching)\b/,
  /\brecommended jobs\b/,
  /\bnew jobs\b/,
  /\d+\s?% off\b/,
  /\bsale\b/,
  /\bnewsletter\b/,
  /\bpromo code\b/,
  /\bcoupon\b/,
  /\bwebinar\b/,
];

const RULES: Record<RuledCategory, { sender: RegExp; terms: RegExp[] }> = {
  bill: {
    sender: /\b(billing|invoices?|ebill|statements?|payments?)\b/,
    terms: [
      /\b(bill|invoice|statement)\b/,
      /\b(amount|balance|payment) due\b/,
      /\bdue (date|on|by)\b/,
      /\bpast due\b/,
      /\bminimum payment\b/,
      /\bautopay\b/,
      /\bpay(ment)? reminder\b/,
    ],
  },
  job: {
    sender: /\b(careers?|recruit(ing|er|ment)?|talent|hiring)\b/,
    terms: [
      /\byour application\b/,
      /\bthank you for applying\b/,
      /\bapplication (received|submitted|status|update)\b/,
      /\binterview\b/,
      /\b(offer letter|job offer)\b/,
      /\b(position|role) (of|at|for|with)\b/,
      /\bcandida(te|cy)\b/,
      /\bhiring (team|manager)\b/,
      /\brecruit(er|ing)\b/,
    ],
  },
  order: {
    sender: /\b(orders?|shipping|shipment|ship-confirm|auto-confirm|delivery|receipts?)\b/,
    terms: [
      /\border\b/,
      /\bshipped\b/,
      /\bout for delivery\b/,
      /\bdelivered\b/,
      /\btracking\b/,
      /\byour package\b/,
      /\breceipt\b/,
      /\bpurchase\b/,
    ],
  },
  security: {
    sender: /\b(security|account-?security|verify|verification)\b/,
    terms: [
      /\bsecurity (alert|code|notice)\b/,
      /\b(new|unusual|suspicious) (sign[- ]?in|login|activity|device)\b/,
      /\bsign[- ]?in (attempt|alert|from)\b/,
      /\bverification code\b/,
      /\b(one[- ]time (code|password|passcode)|otp|2fa|two[- ]factor|passcode)\b/,
      /\bpassword (reset|changed|change)\b/,
      /\breset your password\b/,
      /\bverify your (email|account|identity)\b/,
    ],
  },
};

const CARD = String.raw`(?:(?:credit|debit|visa|mastercard|amex|prepaid)\s+)?card`;
const CARD_ALERT = new RegExp(
  [
    String.raw`\b(?:new|recent)\s+(?:activity|transaction|purchase)s?\s+on\s+your\s+${CARD}`,
    String.raw`\b(?:transaction|purchase|charge)\s+(?:was\s+)?(?:made\s+)?(?:on|with)\s+your\s+${CARD}`,
    String.raw`\byour\s+${CARD}\s+(?:was|has\s+been)\s+(?:charged|used)`,
    String.raw`\b${CARD}\s+(?:purchase|transaction)\s+(?:alert|notification)`,
    String.raw`\b(?:purchase|transaction)\s+alert\b`,
  ].join("|"),
  "i",
);
const CARD_TROUBLE = /\b(suspicious|unusual|unauthori[sz]ed|fraud\w*|declined|blocked|locked|sign[- ]?in (?:attempt|alert|from)|new sign[- ]?in|password)\b/i;

const JOB_STATUS: [JobStatus, RegExp][] = [
  ["rejected", /\b(unfortunately|not (to )?(be )?mov(e|ing) forward|other candidates|not been selected|decided to pursue|regret to inform)\b/],
  ["offer", /\b(offer letter|job offer|pleased to offer|extend an offer)\b/],
  ["interview", /\b(interview|phone screen|schedule a (call|time|chat))\b/],
  ["applied", /\b(thank you for (applying|your application|your interest)|application (received|submitted)|received your application|you applied)\b/],
];

export const AMOUNT =
  /(?:(?:US|CA|C|A)?\$|[€£¥]|\b(?:USD|CAD|EUR|GBP)\s?)\s?\d(?:[\d.,]*\d)?(?:[ \t\u00a0]?(?:USD|CAD|EUR|GBP)\b)?|\b\d(?:[\d.,]*\d)?\s?(?:USD|CAD|EUR|GBP)\b/;

const MONTH = String.raw`(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?`;
const dateAfter = (prefix: string) =>
  new RegExp(
    String.raw`\b(?:${prefix})\b[^\n!?]{0,30}?` +
      String.raw`(?:(\d{4})-(\d{2})-(\d{2})` +
      String.raw`|${MONTH}\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4}))?` +
      String.raw`|(\d{1,2})(?:st|nd|rd|th)?\s+${MONTH}(?:,?\s+(\d{4}))?` +
      String.raw`|(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?)`,
    "i",
  );
const DUE_DATE = dateAfter(String.raw`due(?:\s+date)?|pay(?:ment)?\s+by|payable\s+by`);
const DELIVERY = String.raw`arriv(?:ing|es|al)|deliver(?:y|ed)|expected`;
const DELIVERY_DATE = dateAfter(DELIVERY);
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DELIVERY_DAY = new RegExp(String.raw`\b(?:${DELIVERY})\b[^\n!?]{0,20}?\b(today|tomorrow|${WEEKDAYS.join("|")})\b`, "i");

const ORDER_STATUS: [OrderStatus, RegExp][] = [
  ["out", /\bout for delivery\b/],
  ["delivered", /\b(has been|was|were|is) delivered\b|^delivered\b|\b(package|order|item|parcel) delivered\b/],
  ["shipped", /\bshipped\b|\bon (its|the) way\b|\bin transit\b/],
];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function domainLabels(fromAddress: string): string[] {
  return (fromAddress.split("@")[1] ?? "").toLowerCase().split(".").filter(Boolean);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function dayAhead(reference: Date, days: number): string {
  const day = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate() + days);
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

export function extractDueDate(text: string, reference: Date, pattern = DUE_DATE): string | undefined {
  const m = pattern.exec(text);
  if (!m) return undefined;
  let year: number | null;
  let month: number;
  let day: number;
  if (m[1]) [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if (m[4]) [year, month, day] = [m[6] ? Number(m[6]) : null, MONTHS.indexOf(m[4].toLowerCase()) + 1, Number(m[5])];
  else if (m[8]) [year, month, day] = [m[9] ? Number(m[9]) : null, MONTHS.indexOf(m[8].toLowerCase()) + 1, Number(m[7])];
  // shortcut: n/n dates are read as US month/day, add a locale setting if non-US senders show up
  else [year, month, day] = [m[12] ? Number(m[12]) : null, Number(m[10]), Number(m[11])];
  if (year !== null && year < 100) year += 2000;

  const refYear = reference.getFullYear();
  let y = year ?? refYear;
  const valid = (yy: number) => {
    const d = new Date(Date.UTC(yy, month - 1, day));
    return d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? d : null;
  };
  let date = valid(y);
  if (!date) return undefined;
  if (year === null && date.getTime() < reference.getTime() - 60 * 86_400_000) {
    y += 1;
    date = valid(y);
    if (!date) return undefined;
  }
  return `${y}-${pad(month)}-${pad(day)}`;
}

export function extractDeliveryDate(text: string, reference: Date): string | undefined {
  const day = DELIVERY_DAY.exec(text)?.[1].toLowerCase();
  if (!day) return extractDueDate(text, reference, DELIVERY_DATE);
  const ahead = day === "today" ? 0 : day === "tomorrow" ? 1 : (WEEKDAYS.indexOf(day) - reference.getDay() + 7) % 7;
  return dayAhead(reference, ahead);
}

export function extractCompany(from: string, fromAddress: string): string | undefined {
  if (domainLabels(fromAddress).some((l) => JOB_BOARD_LABELS.has(l))) return undefined;
  let name = from.includes("@") ? "" : from.trim();
  const at = /\bat\s+(.+)$/i.exec(name);
  if (at) name = at[1];
  let previous;
  do {
    previous = name;
    name = name
      .replace(/\s*[-|,:]?\s*\b(recruiting|recruitment|careers?|talent( acquisition)?|hiring|jobs|people|hr|team|via .*)$/i, "")
      .trim();
  } while (name && name !== previous);
  if (name && !/^(no-?reply|notifications?|do not reply|donotreply)$/i.test(name)) return name;

  const labels = domainLabels(fromAddress);
  if (labels.length < 2 || labels.some((l) => ATS_LABELS.has(l))) return undefined;
  const label = labels[labels.length - 2];
  if (PERSONAL_DOMAINS.has(label)) return undefined;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

const PLAN = String.raw`(?:subscription|membership|(?:monthly|annual|yearly|premium|pro|plus|family|basic|standard|team|business|individual|student) plan)`;
const NOT_PLAN = /\b(?:e-?mail|newsletter|mailing list|notification)s? subscriptions?\b|\bsubscription (?:preferences|settings)\b|\b(?:manage|update|change|confirm) (?:your )?subscriptions?\b|\bunsubscribe\b/gi;
const PLAN_WORD = new RegExp(String.raw`\b(?:${PLAN}|free trial|trial period)\b`, "i");
const RENEWS = String.raw`(?:renews|renewed|renewal|renewing|will (?:\w+ )?renew|auto-?renew\w*)`;
const PAID = String.raw`(?:receipt|invoice|payment|charged|billed|paid|thanks? (?:you )?for)`;
const TRIAL_OFFER = /\b(?:start|try|get|claim|begin|activate|enjoy)\b[^.\n]{0,30}\btrial\b/i;
const PLAN_OFFER = new RegExp(String.raw`\b(?:join|try|become|sign up|start|get|upgrade|add|subscribe|save)\b(?:(?!\byour\b)[^.\n]){0,40}\b(?:${PLAN}|member|plus|premium|prime|club)\b`, "i");
const BODY_RENEWAL = new RegExp(String.raw`\bnext billing date\b|\brenews on\b[^.\n]{0,20}\d|\brenews ${MONTH}\s+\d`, "i");
const BODY_AUTO_RENEWAL = new RegExp(String.raw`\byour (?:[\w+]+ ){0,3}?${PLAN}\b[^.\n]{0,60}\b(?:renews automatically|will (?:automatically |auto-?)?renew)\b`, "i");
const OTHERS_PLAN = new RegExp(String.raw`\b(?:its|their)\b[^.\n]{0,40}\b(?:${PLAN}|trial|prices?|pricing)\b`, "i");
const OWN_PRICE = new RegExp(String.raw`(?<!\b(?:what|how|why|means? for)\s+)\byour (?:[\w+]+ ){0,3}?(?:${PLAN}|plan|price|rate|fee|monthly|annual)\b|\bour (?:[\w+]+ ){0,2}?(?:prices?|pricing)\b|\bwe(?:['’]re| are| will|['’]ll)\b[^.\n]{0,30}\b(?:prices?|pricing)\b`, "i");
const PRICE_HEADLINE = /^([A-Z][\w+&]*)(?:['’]s)? (?:(?:[\w+]+ ){0,2}?(?:prices?|pricing|cost)\b|(?:(?:is|will|to) )?(?:rais|increas|hik)\w*)/;
const NOT_BRAND = /^(?:the|an?|this|some|your|our|we|it|price|pricing|cost|upcoming|important|notice|notification|information|reminder|new|small|final|advance|about|regarding|re|changes?|changing|updates?|updated|updating|starting|effective|action|subscription|membership|plan|service|monthly|annual|yearly|premium|pro|plus|family|basic|standard|team|business|individual|student)$/i;
const FAILED = String.raw`(?:fail(?:ed|ure)|declined|unsuccessful|rejected|overdue|past due|(?:did not|didn['’]t) go through|(?:(?:could|was) not|(?:could|was)n['’]t) (?:be )?(?:processed|completed|collected|successful))`;
const TROUBLE = String.raw`(?:problem|issue|trouble|error)`;
const NOT_PAID_SUBJECT = new RegExp(
  [
    String.raw`\brefund(?:s|ed)?\b(?! (?:policy|terms))`,
    String.raw`\b(?:payment|billing|charge|card)\b[^\n]{0,30}\b(?:${FAILED}|${TROUBLE})\b`,
    String.raw`\b(?:${TROUBLE}|failed|declined|unable to|could not|couldn['’]t)\b[^\n]{0,40}\b(?:payment|card|charge|billing|renew)\b`,
    String.raw`\b(?:update|fix)\b[^\n]{0,15}\b(?:payment|billing|card)\b`,
  ].join("|"),
  "i",
);
const NOT_PAID = new RegExp(
  String.raw`(?<!\b(?:if|how|unless|should|in case)\b[^.\n]{0,80})(?:` +
    [
      String.raw`\b(?:been|was|were|we(?:['’]ve)?|have) (?:\w+ )?refunded\b`,
      String.raw`\brefund (?:has been|was|is) (?:issued|processed|sent|approved|complete|being processed|on (?:its|the) way)\b`,
      String.raw`\b(?:issued|processed|sent|got|received|approved) (?:you )?(?:an?|your|the) (?:\w+ )?refund\b`,
      String.raw`\b(?:sent|paid|returned|credited) (?:${AMOUNT.source}) back\b|\bsent back\b|\b(?:returned|credited) (?:${AMOUNT.source})`,
      String.raw`\b(?:payments?|charge|card|payment method)\b(?: [\w$.,]+){0,5}? ${FAILED}\b`,
      String.raw`\bfailed payment\b`,
      String.raw`(?:\b(?:was|is|had|hit|having|have|into)|['’]s) (?:an? |some )?${TROUBLE}\b[^.\n]{0,20}\b(?:payment|card|charg\w+|billing)\b`,
      String.raw`\b(?:could not|couldn['’]t|(?:was|were|are) (?:unable|not able) to|weren['’]t able to|unable to) (?:process|charge|collect|complete|renew|take)\b`,
    ].join("|") +
    ")",
  "i",
);
const JOB_TALK = /\byour interest in\b|\b(?:applying|applicants?|candidates?|intern|internships?|hiring|vacancy|your (?:resume|cv))\b|\b(?:this|the|our)\b[^.\n]{0,40}\b(?:position|role|opening)\b/i;
const SENTENCE = String.raw`(?<!\b(?:if|unless|cancel|trial)\b[^.\n]{0,80})`;
const ENDS = new RegExp(String.raw`${SENTENCE}\b${PLAN}\b(?:(?!\btrial\b)[^.\n]){0,40}\b(?:will end|will be cancell?ed|ends on|is ending|is set to (?:end|cancel))\b(?![^.\n]{0,80}\b(?:if|unless|renews?)\b)`, "i");
const NO_MORE_CHARGES = new RegExp(String.raw`${SENTENCE}\b(?:(?:won['’]t|will not) be (?:charged|billed) (?:again|any ?more|any further)|no (?:further|more|future) (?:charges|payments))\b(?!\s+(?:until|before))`, "i");
const JOB_TRIAL = /\btrial (?:shift|day|task|project|work)\b/i;
const DAY_COUNT = /\b\d{1,3}[- ](?:day|week)s?\b/i;
const KEEPS_RENEWING = /\bwill (?:automatically |auto-?)?renew\b|\brenews (?:on|automatically)\b/i;
const PAID_SUBJECT = /\b(?:receipt|invoice|payment (?:received|confirmation|confirmed|successful))\b/i;

const SUBSCRIPTION_KINDS: [SubscriptionKind, RegExp][] = [
  ["ended", new RegExp(String.raw`\b(?:${PLAN}|trial)\b[^.\n]{0,40}(?<!\buntil |\bunless )\b(?:cancell?ed|cancellation|has (?:ended|expired)|won['’]t renew|will not renew)\b(?<!\btrial has (?:ended|expired))|\bcancell(?:ed|ation)\b[^.\n]{0,30}\b${PLAN}\b`, "i")],
  ["price", /\b(?:price|cost|rate|fee)s?\b[^.\n]{0,50}\b(?:increas\w+|going up|goes up|chang(?:es?|ing)|rais(?:es?|ed|ing))\b|\b(?:increas\w+|chang(?:es?|ing)|rais(?:es?|ed|ing)|updat(?:es?|ed|ing))\b[^.\n]{0,40}\b(?:price|pricing)\b/i],
  ["trial", /\btrial\b[^.\n]{0,60}\b(?:ends?|ending|expires?|expiring|is (?:almost )?over|converts?)\b|\b(?:ends?|ending|expires?|expiring)\b[^.\n]{0,20}\btrial\b/i],
  ["renewal", new RegExp(String.raw`\b${PLAN}\b[^.\n]{0,80}\b${RENEWS}\b|\b${RENEWS}\b[^.\n]{0,60}\b${PLAN}\b|\bnext billing date\b|\bauto-?renew\w*|\brenews (?:on|in|today|tomorrow|automatically)\b|\b${PLAN}\b[^.\n]{0,80}\bnext (?:payment|charge)\b`, "i")],
  ["receipt", new RegExp(String.raw`\b${PLAN}\b[^.\n]{0,60}\b${PAID}\b|\b${PAID}\b[^.\n]{0,60}\b${PLAN}\b`, "i")],
];

const PERIODS: [SubscriptionPeriod, RegExp][] = [
  ["quarter", /\bquarterly\b|\bevery (?:3|three) months\b/i],
  ["month", /\bmonthly\b|(?:\/|\bper |\bevery |\beach |\d a )\s*mo(?:nth)?\b/i],
  ["year", /\b(?:annual(?:ly)?|yearly)\b|(?:\/|\bper |\bevery |\beach |\d a )\s*(?:yr|year)\b/i],
  ["week", /\bweekly\b|(?:\/|\bper |\bevery |\beach |\d a )\s*(?:wk|week)\b/i],
];
const PRICE = `(?:${AMOUNT.source})`;
const PRICE_PER = new RegExp(String.raw`(${PRICE})\s*(?:\/|per|a|every|each)\s*(?:mo|month|yr|year|wk|week|quarter)\b`, "i");
const PRICE_MOVE = new RegExp(String.raw`\bfrom\s+(${PRICE})[^.\n]{0,30}?\s+to\s+(${PRICE})`, "i");
const PRICE_NEW = new RegExp(String.raw`\b(?:to|be|pay|now)\s+(${PRICE})`, "i");
const NEXT_DATE = dateAfter(String.raw`next\s+(?:billing|payment|charge|renewal)(?:\s+date)?|renews?|renewal(?:\s+date)?|ends?|ending|expires?|expiring`);
const ANY_DATE = dateAfter(String.raw`renewed|charged|billed|effective|starting|beginning|from|as\s+of|on|until`);
const SOON = /\b(?:renews?|renewing|ends?|ending|expires?|expiring)\s+(?:in\s+(\d{1,2})\s+(day|week)s?|(today|tomorrow))\b/i;
const SENDER_NOISE = /\s*[-|,:]?\s*\b(?:billing|support|payments?|receipts?|invoices?|subscriptions?|memberships?|accounts?|notifications?|customer (?:service|care)|no-?reply|inc\.?|ltd\.?|llc)(?:\s.*)?$/i;

const isFree = (amount: string) => !/[1-9]/.test(amount);

function subscriptionPrice(head: string, body: string): string | undefined {
  const per = PRICE_PER.exec(head)?.[1] ?? PRICE_PER.exec(body)?.[1];
  if (per && !isFree(per)) return per.trim();
  const all = `${head}\n${body}`.match(new RegExp(PRICE, "g")) ?? [];
  return all.find((amount) => !isFree(amount))?.trim();
}

function subscriptionPeriod(text: string): SubscriptionPeriod | undefined {
  const found = PERIODS.map(([period, re]) => ({ period, at: text.search(re) })).filter((p) => p.at >= 0);
  return found.sort((a, b) => a.at - b.at)[0]?.period;
}

function subscriptionDate(text: string, reference: Date): string | undefined {
  const soon = SOON.exec(text);
  if (soon) {
    const days = soon[3] ? (soon[3].toLowerCase() === "today" ? 0 : 1) : Number(soon[1]) * (soon[2].toLowerCase() === "week" ? 7 : 1);
    return dayAhead(reference, days);
  }
  return extractDueDate(text, reference, NEXT_DATE) ?? extractDueDate(text, reference, ANY_DATE);
}

const STORE = /^(?:apple|app store|itunes|google(?: play| payments)?|amazon|microsoft|paypal|roku)\b/i;
const PRODUCT = String.raw`((?:i(?=[A-Z]))?[A-Z][\w+&'’-]*(?: (?:[A-Z0-9][\w+&'’-]*|\+)){0,4})`;
const STORE_PRODUCTS = [
  new RegExp(String.raw`\b(?:subscription|membership) to (?:the )?${PRODUCT}`),
  new RegExp(String.raw`\b[Yy]our ${PRODUCT} (?:[Ss]ubscription|[Mm]embership|[Pp]lan|[Tt]rial|[Ff]ree [Tt]rial)\b`),
  new RegExp(String.raw`(?:^|\n)Merchant:?\s+${PRODUCT}`),
];
const TIER = /^(?:(?:premium|pro|plus|family|basic|standard|team|business|individual|student|monthly|annual|yearly|weekly|free|new|current|subscription|receipt)\s*)+$/i;

const NOT_PRODUCT = /\b(?:auto-?renew\w*|renew\w*|subscriptions?|memberships?|plan|total|subtotal|tax|price|payments?|paid|amount|order|invoice|receipt|date|billing|billed|card|visa|mastercard|amex|account|problem|quantity|qty|items?|description|status|details|transaction|merchant|hi|hello|dear|your?|manage|cancel|report)\b/i;
const WHOLE_PRODUCT = new RegExp(`^${PRODUCT}$`);
const APP_STORE = /^(?:apple|app store|itunes|google)\b/i;
const LINES_ABOVE = 4;

const isProduct = (name: string) =>
  WHOLE_PRODUCT.test(name) && !TIER.test(name) && !NOT_PRODUCT.test(name) && !STORE.test(name.replace(/^(?:apple|google|amazon|microsoft) (?=\S)/i, ""));

function productAboveRenewal(text: string): string | undefined {
  const lines = text.split("\n").map((l) => l.trim());
  const at = lines.findIndex((l) => /^(?:renews|next billing)\b/i.test(l));
  for (const above of at > 0 ? lines.slice(Math.max(0, at - LINES_ABOVE), at).reverse() : []) {
    const name = above.replace(new RegExp(String.raw`${PRICE}.*$`), "").replace(/\s*\([^)]*\)\s*$/, "").replace(/ with .*$/i, "").trim();
    if (isProduct(name)) return name;
    if (name && !TIER.test(name) && !NOT_PRODUCT.test(name)) return undefined;
  }
  return undefined;
}

function storeProduct(from: string, texts: string[]): string | undefined {
  if (!STORE.test(from.trim())) return undefined;
  for (const text of texts) {
    const named = STORE_PRODUCTS.map((pattern) => pattern.exec(text)?.[1].replace(/[.'’-]+$/, "") ?? "").find(isProduct);
    const name = named ?? (APP_STORE.test(from.trim()) ? productAboveRenewal(text) : undefined);
    if (name) return name;
  }
  return undefined;
}

function serviceName(from: string, fromAddress: string): string {
  const name = from.includes("@") ? "" : from.replace(SENDER_NOISE, "").trim();
  return extractCompany(name, fromAddress) ?? (name || fromAddress);
}

const isJobTalk = (head: string) => JOB_TALK.test(head) && !AMOUNT.test(head);
const NOTICES = SUBSCRIPTION_KINDS.filter(([kind]) => kind === "renewal" || kind === "trial").map(([, re]) => re);
const isNotice = (text: string) => NOTICES.some((re) => re.test(text)) && !JOB_TRIAL.test(text) && !TRIAL_OFFER.test(text);

function isClearNotice(rawSubject: string, reference: Date): boolean {
  const subject = rawSubject.replace(NOT_PLAN, " ");
  return isNotice(subject) && !JOB_TALK.test(subject) && (DAY_COUNT.test(subject) || !!subscriptionDate(subject, reference));
}

function isPriceNews({ subject, from, fromAddress }: ClassifyInput): boolean {
  const brand = PRICE_HEADLINE.exec(subject)?.[1];
  return !!brand && !NOT_BRAND.test(brand) && !`${from} ${fromAddress}`.toLowerCase().includes(brand.toLowerCase());
}

export function findSubscription(input: ClassifyInput, reference: Date): MailSubscription | undefined {
  const head = `${input.subject}\n${input.snippet}`.replace(NOT_PLAN, " ");
  const body = (input.text ?? "").replace(NOT_PLAN, " ");
  let kind = SUBSCRIPTION_KINDS.find(([k, re]) => {
    if (k === "trial" && TRIAL_OFFER.test(head)) return false;
    if (k === "price" && !(PLAN_WORD.test(`${head}\n${body}`) && OWN_PRICE.test(head) && !isPriceNews(input))) return false;
    if (k === "ended" && !KEEPS_RENEWING.test(head) && (ENDS.test(head) || (PLAN_WORD.test(head) && NO_MORE_CHARGES.test(head)))) return true;
    return re.test(head);
  })?.[0];
  const paid = PAID_SUBJECT.test(input.subject);
  if (paid && (kind === "renewal" || kind === "receipt") && PLAN_OFFER.test(head) && !PLAN_WORD.test(input.subject)) kind = undefined;
  if (!kind && paid && (BODY_RENEWAL.test(body) || (BODY_AUTO_RENEWAL.test(body) && !PLAN_OFFER.test(body)))) kind = "receipt";
  if (!kind || OTHERS_PLAN.test(head) || (isJobTalk(head) && !isClearNotice(input.subject, reference))) return undefined;
  if (kind !== "ended" && (NOT_PAID_SUBJECT.test(input.subject) || NOT_PAID.test(head))) return undefined;

  const text = `${head}\n${body}`;
  const move = kind === "price" ? PRICE_MOVE.exec(text) : null;
  const price = move ? move[2].trim() : ((kind === "price" && PRICE_NEW.exec(text)?.[1].trim()) || subscriptionPrice(head, body));
  const period = subscriptionPeriod(text);
  const date = subscriptionDate(text, reference);
  return {
    kind,
    service: (storeProduct(input.from, [head, body]) ?? serviceName(input.from, input.fromAddress)).slice(0, 80),
    ...(price && { price }),
    ...(move && { oldPrice: move[1].trim() }),
    ...(period && { period }),
    ...(date && { date }),
  };
}

export function classify(input: ClassifyInput, reference: Date): Classification {
  const subject = input.subject.toLowerCase();
  const snippet = input.snippet.toLowerCase();
  const sender = `${input.from} ${input.fromAddress}`.toLowerCase();

  if (MARKETING.some((re) => re.test(subject) || re.test(input.from.toLowerCase()))) {
    return { category: null, confident: false };
  }

  if ((CARD_ALERT.test(input.subject) || CARD_ALERT.test(input.snippet)) && !CARD_TROUBLE.test(`${input.subject}\n${input.snippet}`)) {
    return { category: "order", confident: true };
  }

  const isAts = domainLabels(input.fromAddress).some((l) => ATS_LABELS.has(l));
  const clearNotice = !isAts && !RULES.job.sender.test(sender) && !RULES.job.terms.some((term) => term.test(subject)) && isClearNotice(input.subject, reference);
  const scores = CATEGORIES.map((category) => {
    const rule = RULES[category];
    if (category === "job" && clearNotice) return { category, score: 0 };
    let score = rule.sender.test(sender) ? 2 : 0;
    if (category === "job" && isAts) score += 3;
    for (const term of rule.terms) {
      if (term.test(subject)) score += 2;
      if (term.test(snippet)) score += 1;
    }
    return { category, score };
  }).sort((a, b) => b.score - a.score);

  const [top, second] = scores;
  const subscription = findSubscription(input, reference);
  const unrelated = top.score === 0 || top.category === "security";
  if (subscription && unrelated && top.score < STRONG) return { category: "subscription", confident: true, subscription };
  if (top.score === 0) {
    const head = `${input.subject}\n${input.snippet}`.replace(NOT_PLAN, " ");
    const mentioned = (PLAN_WORD.test(head) || (JOB_TALK.test(head) && isNotice(head))) && !JOB_TALK.test(input.subject);
    return { category: mentioned ? "subscription" : null, confident: false };
  }

  const result: Classification = {
    category: top.category,
    confident: top.score >= STRONG && top.score > second.score,
  };
  const text = `${input.subject}\n${input.snippet}`;

  if (subscription && !unrelated && top.category !== "job") result.subscription = subscription;
  if (top.category === "bill") {
    const amount = AMOUNT.exec(text)?.[0].trim();
    const dueDate = extractDueDate(text, reference);
    if (amount) result.amount = amount;
    if (dueDate) result.dueDate = dueDate;
  }
  if (top.category === "job") {
    const company = extractCompany(input.from, input.fromAddress);
    if (company) result.company = company;
    const lower = text.toLowerCase();
    result.jobStatus = JOB_STATUS.find(([, re]) => re.test(lower))?.[0] ?? "update";
  }
  if (top.category === "order") {
    result.orderStatus = ORDER_STATUS.find(([, re]) => re.test(subject) || re.test(snippet))?.[0] ?? "ordered";
    const deliveryDate = result.orderStatus === "out" ? dayAhead(reference, 0) : extractDeliveryDate(text, reference);
    if (deliveryDate && result.orderStatus !== "delivered") result.deliveryDate = deliveryDate;
  }
  return result;
}
