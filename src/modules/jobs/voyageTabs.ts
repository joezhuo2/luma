import type { Tab } from "./tracker";

export type VoyageTab = Tab | "profile";

export const TABS: { id: VoyageTab; label: string; empty: string }[] = [
  { id: "found", label: "Found", empty: "No open finds. Press Search to look for postings that fit you." },
  { id: "prepared", label: "Prepared", empty: "Nothing is waiting for you to submit. Press Apply to get forms filled in." },
  { id: "applied", label: "Applied", empty: "No applications are out." },
  { id: "interviews", label: "Interviews", empty: "No interviews yet." },
  { id: "offers", label: "Offers", empty: "No offers yet." },
  { id: "rejected", label: "Rejected", empty: "No rejections." },
  { id: "skipped", label: "Skipped", empty: "Nothing skipped." },
  { id: "profile", label: "Profile", empty: "Your profile is empty. Press Sync profile to fill it from GitHub, LinkedIn and your notes." },
];

const CLOSED: VoyageTab[] = ["rejected", "skipped"];

export const shownTabs = (closed: boolean, open: VoyageTab) => TABS.filter((t) => closed || t.id === open || !CLOSED.includes(t.id));
