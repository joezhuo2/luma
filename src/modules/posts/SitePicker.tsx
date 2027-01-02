import { PillTabs } from "@/components/ui/pill-tabs";
import { useBrowserState } from "@/lib/ai/claudeBrowser";
import { useSignalChat } from "./chatStore";
import type { Platform } from "./model";
import { INSTAGRAM, type Site } from "./reels/model";
import { SITES } from "./tabs";

function useNote(site: Site): string | undefined {
  const { live } = useSignalChat(site);
  const { ask } = useBrowserState(live?.chat ?? "");
  return live ? (ask ? "Claude waits for your answer" : "Claude is working") : undefined;
}

/** The sites of The Signal, with a dot on each one where Claude is at work. */
export function SitePicker({ site, onPick, due }: { site: Site; onPick: (site: Site) => void; due: (site: Platform) => number }) {
  const notes: Record<Site, string | undefined> = { x: useNote("x"), linkedin: useNote("linkedin"), instagram: useNote(INSTAGRAM) };
  return <PillTabs<Site> radio label="Platform" value={site} onChange={onPick} items={SITES.map((s) => ({ ...s, count: s.id === INSTAGRAM ? 0 : due(s.id), note: notes[s.id] }))} />;
}
