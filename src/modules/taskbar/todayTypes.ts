export type WeatherIcon = "sun" | "moon" | "partly" | "rain" | "storm" | "snow" | "fog" | "wind";

export interface TodayWeather {
  place: string;
  temp: number | null;
  condition: string;
  icon: WeatherIcon;
  feels: number | null;
  humidity: number | null;
  wind: string;
  hours: { at: number; temp: number; icon: WeatherIcon; rain: number | null }[];
  days: { name: string; high: number | null; low: number | null; icon: WeatherIcon; rain: number | null }[];
  alert: string | null;
}

export interface TodayGithub {
  unread: number;
  items: { title: string; repo: string; url: string; kind: "pr" | "issue" }[];
  days: number[];
  today: number;
}

export interface TodayEvent {
  id: string;
  title: string;
  at: number;
  end: number;
  allDay: boolean;
  kind: "event" | "task";
}

export interface TodayOrbit {
  habits: { id: string; name: string; done: boolean; streak: number }[];
  mood: number | null;
}

export interface TodayLedger {
  pl: number | null;
  currency: string;
  symbols: { symbol: string; pl: number }[];
  fills: { id: string; text: string; at: number }[];
  unread: number;
  rules: { trades: number; maxTrades: number; losses: number; alerts: { id: string; text: string }[] } | null;
}

export interface TodayMail {
  id: string;
  title: string;
  detail: string;
  kind: "interview" | "offer" | "followup" | "delivery";
  at: number;
  unread: boolean;
}

export interface TodayMoney {
  cards: { name: string; amount: number | null; due: number }[];
  budgets: { name: string; used: number }[];
  currency: string;
  period: string;
  flow: { day: string; income: number; spent: number }[];
  spending: { name: string; value: number; color: string }[];
}

export interface TodayStudy {
  exam: { name: string; at: number } | null;
  due: number;
  quiz: { id: string; front: string; back: string } | null;
}

export interface TodayGap {
  until: number;
  task: { id: string; title: string; minutes: number } | null;
}

export interface TodayTasks {
  today: number;
  all: number;
  upcoming: number;
  items: { id: string; title: string; detail: string; overdue: boolean }[];
}

export interface TodayPage {
  id: string;
  name: string;
  kind: "page" | "note" | "task";
}

export interface Today {
  at: number;
  weather: TodayWeather | null;
  github: TodayGithub | null;
  events: TodayEvent[];
  orbit: TodayOrbit | null;
  ledger: TodayLedger | null;
  mail: TodayMail[];
  money: TodayMoney | null;
  study: TodayStudy | null;
  gap: TodayGap | null;
  tasks: TodayTasks | null;
  packages: string[];
  pages: TodayPage[];
  repos: string[];
}

export type ReviewGrade = "again" | "hard" | "good" | "easy";

export type TodayAction =
  | { type: "quick-add"; text: string; day?: string | null }
  | { type: "task"; title: string; notes: string }
  | { type: "task-done"; id: string }
  | { type: "mood"; value: number }
  | { type: "habit"; id: string; done: boolean }
  | { type: "review"; id: string; grade: ReviewGrade }
  | { type: "open"; kind: "page" | "note" | "task" | "mail" | "event"; id: string };
