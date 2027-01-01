import { parseJsonReply, type AskAiInput } from "@/lib/ai/ai";
import type { AssistantAi } from "@/lib/settings/assistantSettings";
import type { MailItem } from "@/lib/mail/mail";
import { realDay } from "./noteBody";
import { DATA_RULE, wrap } from "./prompt";
import { JOB_LABEL, WAITING_LABEL, type Job, type JobFields, type Waiting } from "./model";

const facts = (job: Job) =>
  [
    ["Company", job.company],
    ["Role", job.role],
    ["Status", JOB_LABEL[job.status]],
    ["Contact", job.contact],
    ["Applied", job.applied],
    ["Last contact", job.last_contact],
    ["Who owes a reply", WAITING_LABEL[job.waiting_on]],
    ["Next step", [job.next, job.next_date].filter(Boolean).join(", ")],
    ["Call", job.call_at.replace("T", " ")],
    ["Posting", job.url],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");

const PREP_SYSTEM = [
  "You write a one-page prep sheet the user reads right before a call about a job.",
  DATA_RULE,
  "Use only what the data says about the user, the people and what was already said. Mark anything you add from general knowledge about the company with (check). Never invent names, numbers or promises.",
  "Write markdown, under 450 words, with these headings: ### In short, ### Who you are talking to, ### What to bring up, ### Likely questions, ### Questions to ask. Leave out a heading you have nothing for.",
].join("\n");

export function prepInput(ai: AssistantAi, job: Job, log: string, mails: MailItem[], notes: { path: string; text: string }[]): AskAiInput {
  const parts = [
    wrap("application", `${facts(job)}\n\nLog:\n${log || "empty"}`, 8000),
    ...mails.slice(0, 8).map((m) => wrap("mail", `${m.receivedAt.slice(0, 10)} from ${m.from}\n${m.subject}\n${m.snippet}`, 700)),
    ...notes.map((n) => wrap("note", `${n.path}\n${n.text}`, 3000)),
  ];
  return { ...ai, system: PREP_SYSTEM, messages: [{ role: "user", content: `Write the prep sheet.\n\n${parts.join("\n\n")}` }], maxTokens: 4000 };
}

const DEBRIEF_SYSTEM = [
  "You turn a spoken recap of a job call into notes.",
  DATA_RULE,
  'Reply with JSON only: {"log": string[], "next": string, "next_date": "YYYY-MM-DD" or "", "waiting_on": "me" | "them" | ""}.',
  "log: 1 to 6 short bullets in the user's own words, only what was said. next: the one next step, or an empty string. next_date: only when a date or day was said. waiting_on: who has to act next.",
].join("\n");

export function debriefInput(ai: AssistantAi, job: Job, text: string, today: string): AskAiInput {
  const weekday = new Date(`${today}T12:00:00`).toLocaleDateString("en-US", { weekday: "long" });
  return {
    ...ai,
    system: DEBRIEF_SYSTEM,
    messages: [{ role: "user", content: `Today is ${weekday}, ${today}.\n\n${wrap("application", facts(job), 2000)}\n\n${wrap("call", text, 12_000)}` }],
    maxTokens: 2000,
  };
}

export interface Debrief extends Pick<JobFields, "next" | "next_date" | "waiting_on"> {
  log: string;
}

const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function parseDebrief(reply: string, today: string): Debrief {
  const v = parseJsonReply<Record<string, unknown> | null>(reply);
  const bullets = (Array.isArray(v?.log) ? v.log : [v?.log]).map((l) => line(l, 400).replace(/^[-*•]\s*/, "")).filter(Boolean).slice(0, 8);
  if (!bullets.length) throw new Error("The AI reply had no notes in it");
  const date = line(v?.next_date, 10);
  const waiting = line(v?.waiting_on, 4);
  return {
    log: bullets.join("\n"),
    next: line(v?.next, 200),
    next_date: realDay(date) && date >= today ? date : "",
    waiting_on: (waiting === "me" || waiting === "them" ? waiting : "") as Waiting,
  };
}
