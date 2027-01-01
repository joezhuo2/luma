import { isDesktop } from "@/lib/native/platform";
import type { Reel } from "./model";

const DAY = 86_400_000;
const USUAL_DAYS = 7;

const call = async <T,>(command: string, args?: Record<string, unknown>) => (await import("@tauri-apps/api/core")).invoke<T>(command, args);

export function parseStars(raw: unknown): Map<string, number[]> {
  const repos = Object.values(((raw as { data?: Record<string, unknown> } | null)?.data ?? {}) as Record<string, { nameWithOwner?: string; stargazers?: { edges?: { starredAt?: string }[] } } | null>);
  return new Map(repos.flatMap((r) => (r?.nameWithOwner ? [[r.nameWithOwner.toLowerCase(), (r.stargazers?.edges ?? []).map((e) => Date.parse(e.starredAt ?? "")).filter(Number.isFinite)] as const] : [])));
}

export function starsAround(posted: string, at: number[], now: Date): Pick<Reel, "stars_usual" | "stars_day" | "stars_week"> | null {
  const start = new Date(posted).getTime();
  if (!Number.isFinite(start) || start > now.getTime()) return null;
  const within = (from: number, to: number) => at.filter((t) => t >= from && t < to).length;
  return { stars_usual: Math.round((within(start - USUAL_DAYS * DAY, start) / USUAL_DAYS) * 100) / 100, stars_day: within(start, start + DAY), stars_week: within(start, start + 7 * DAY) };
}

export async function repoNames(): Promise<string[]> {
  if (!isDesktop()) return [];
  const list = await call<{ nameWithOwner?: string }[]>("github_repos").catch(() => []);
  return Array.isArray(list) ? list.flatMap((r) => (r.nameWithOwner ? [r.nameWithOwner] : [])) : [];
}

export const repoFor = (project: string, repos: string[]) => (project ? (repos.find((r) => r.split("/")[1].toLowerCase() === project.toLowerCase()) ?? "") : "");

export const readStars = async (repos: string[]) => (repos.length ? parseStars(await call<unknown>("github_stars", { repos: repos.slice(0, 20) })) : new Map<string, number[]>());
