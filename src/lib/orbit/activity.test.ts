import { describe, expect, it } from "vitest";
import { parseActivity, sleepBefore, topApps, type PcTimes } from "./activity";

const at = (text: string) => new Date(text).getTime() / 1000;

describe("parseActivity", () => {
  it("keeps releases inside the range and sorts repos by commits", () => {
    const repo = (name: string, totalCount: number, releases: object[] = []) => ({
      nameWithOwner: `me/${name}`,
      defaultBranchRef: { target: { history: { totalCount, nodes: [{ messageHeadline: `work on ${name}` }] } } },
      releases: { nodes: releases },
    });
    const release = (tagName: string, publishedAt: string, isDraft = false) => ({ tagName, url: `https://x/${tagName}`, publishedAt, isDraft });
    const raw = {
      data: {
        viewer: { repositories: { nodes: [repo("a", 2), repo("b", 9, [release("v2", "2026-12-25T10:00:00Z"), release("v1", "2026-12-20T10:00:00Z"), release("v3", "", true)]), { nameWithOwner: "me/empty", defaultBranchRef: null, releases: { nodes: [] } }] } },
        prs: { nodes: [{ number: 4, title: "Add x", url: "u", mergedAt: "2026-12-25T11:00:00Z", repository: { nameWithOwner: "me/a" } }] },
        issues: { nodes: [] },
      },
    };
    const got = parseActivity(raw, "2026-12-25T00:00:00Z", "2026-12-26T00:00:00Z");
    expect(got.commits.map((c) => [c.repo, c.count])).toEqual([["b", 9], ["a", 2]]);
    expect(got.releases.map((r) => r.title)).toEqual(["v2"]);
    expect(got.merged[0].title).toBe("Add x (#4)");
  });

  it("reads anything unexpected as nothing", () => {
    expect(parseActivity(null, "", "")).toEqual({ commits: [], releases: [], merged: [], closed: [] });
  });
});

describe("sleepBefore", () => {
  const times = (active: PcTimes["active"]): PcTimes => ({ apps: {}, active });

  it("takes the longest overnight break", () => {
    const t = times({
      "2026-12-25": [[at("2026-12-25T10:00"), at("2026-12-25T13:00")], [at("2026-12-25T18:30"), at("2026-12-26T01:00")]],
      "2026-12-26": [[at("2026-12-26T08:30"), at("2026-12-26T09:00")]],
    });
    expect(sleepBefore(t, "2026-12-26")).toEqual({ day: "2026-12-26", from: at("2026-12-26T01:00"), to: at("2026-12-26T08:30"), hours: 7.5 });
  });

  it("is unknown without use the evening before, or after a short break", () => {
    expect(sleepBefore(times({ "2026-12-26": [[at("2026-12-26T08:30"), at("2026-12-26T09:00")]] }), "2026-12-26")).toBeNull();
    const short = times({ "2026-12-25": [[at("2026-12-25T20:00"), at("2026-12-26T06:00")]], "2026-12-26": [[at("2026-12-26T08:00"), at("2026-12-26T09:00")]] });
    expect(sleepBefore(short, "2026-12-26")).toBeNull();
  });
});

it("adds up an app that ran from two places", () => {
  const t: PcTimes = { active: {}, apps: { d: { "C:\\a\\nova.exe": 10, "D:\\nova.exe": 5, Chrome: 12, "Claude_x!Claude": 1 } } };
  expect(topApps(t, "d")).toEqual([{ app: "nova", seconds: 15 }, { app: "Chrome", seconds: 12 }, { app: "Claude", seconds: 1 }]);
});
