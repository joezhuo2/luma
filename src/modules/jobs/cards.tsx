import type { CardDef, CardField, CardProps } from "@/components/cards/card";
import { lazyCard } from "@/components/cards/lazyCard";
import { columns } from "@/components/cards/useColumns";
import { PageCard } from "./pageCards";
import { WEEK_FIELDS } from "./weekChart";

const jobCard = (name: "ApplicationsCard" | "NeedsCard" | "NextCard" | "WeeksCard") => lazyCard<CardProps>(() => import("./JobCards").then((m) => ({ default: m[name] })));
const ApplicationsCard = jobCard("ApplicationsCard");
const NeedsCard = jobCard("NeedsCard");
const NextCard = jobCard("NextCard");
const WeeksCard = jobCard("WeeksCard");
const PrepCard = lazyCard<CardProps>(() => import("./CallCards").then((m) => ({ default: m.PrepCard })));
const DebriefCard = lazyCard<CardProps>(() => import("./CallCards").then((m) => ({ default: m.DebriefCard })));

const items = (label: string, when?: CardField["when"]): CardField => ({ key: "items", type: "number", label, min: 1, max: 20, default: 20, when });

export const VOYAGE_CARDS: readonly CardDef[] = [
  {
    id: "chat",
    label: "Chat",
    defaultSize: { w: 3, h: 2 },
    minSize: { w: 1, h: 2 },
    settings: [{ key: "commands", type: "switch", label: "Score, Tailor resume and Apply", default: true }],
    render: (card) => <PageCard id="chat" {...card} />,
  },
  {
    id: "needs",
    label: "Needs you",
    defaultSize: { w: 3, h: 1 },
    pinnable: true,
    settings: [
      { key: "follow", type: "switch", label: "Follow-ups", default: true },
      items("Items at most", ({ w, h }) => w * h === 1 && columns() > 1),
    ],
    render: (card) => <PageCard id="needs" {...card} fallback={<NeedsCard {...card} />} />,
  },
  {
    id: "applications",
    label: "Applications",
    defaultSize: { w: 3, h: 3 },
    minSize: { w: 2, h: 2 },
    pinnable: true,
    settings: [
      { key: "closed", type: "switch", label: "Rejected and Skipped tabs", default: true },
      { key: "notes", type: "switch", label: "Notes under each posting", default: true },
    ],
    render: (card) => <PageCard id="applications" {...card} fallback={<ApplicationsCard {...card} />} />,
  },
  {
    id: "next",
    label: "Next interview",
    defaultSize: { w: 1, h: 1 },
    startHidden: true,
    pinnable: true,
    settings: [items("Later calls at most")],
    render: (card) => <PageCard id="next" {...card} fallback={<NextCard {...card} />} />,
  },
  {
    id: "weeks",
    label: "Applications per week",
    defaultSize: { w: 2, h: 1 },
    startHidden: true,
    pinnable: true,
    settings: [...WEEK_FIELDS, items("Applications listed at most", ({ w, h }) => w > 1 || h > 1)],
    render: (card) => <WeeksCard {...card} />,
  },
  { id: "prep", label: "Call prep", defaultSize: { w: 2, h: 2 }, minSize: { w: 1, h: 2 }, startHidden: true, pinnable: true, render: (card) => <PrepCard {...card} /> },
  { id: "debrief", label: "Call notes", defaultSize: { w: 1, h: 2 }, minSize: { w: 1, h: 2 }, startHidden: true, pinnable: true, render: (card) => <DebriefCard {...card} /> },
];

export default VOYAGE_CARDS;
