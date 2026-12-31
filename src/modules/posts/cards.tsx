import type { CardDef, CardField, CardProps } from "@/components/cards/card";
import { lazyCard } from "@/components/cards/lazyCard";
import { PageCard } from "@/modules/jobs/pageCards";
import { WEEK_FIELDS } from "@/modules/jobs/weekChart";
import { SITES } from "./tabs";

const signalCard = (name: "PostsCard" | "RepliesCard" | "ResultsCard" | "WeeksCard" | "PrioritiesCard" | "LessonsCard" | "LastRunCard") =>
  lazyCard<CardProps>(() => import("./SignalCards").then((m) => ({ default: m[name] })));
const PostsCard = signalCard("PostsCard");
const RepliesCard = signalCard("RepliesCard");
const ResultsCard = signalCard("ResultsCard");
const WeeksCard = signalCard("WeeksCard");
const PrioritiesCard = signalCard("PrioritiesCard");
const LessonsCard = signalCard("LessonsCard");
const LastRunCard = signalCard("LastRunCard");

const ON_PAGE = { id: "page", label: "As on the page" };
const SITE: CardField = { key: "site", type: "choice", label: "Platform", options: [ON_PAGE, ...SITES], default: ON_PAGE.id };
const items = (label: string, when?: CardField["when"]): CardField => ({ key: "items", type: "number", label, min: 1, max: 20, default: 20, when });

export const isFull = ({ w, h }: { w: number; h: number }) => w > 1 && h > 1;

export const SIGNAL_CARDS: readonly CardDef[] = [
  { id: "chat", label: "Chat", defaultSize: { w: 3, h: 2 }, minSize: { w: 1, h: 2 }, render: (card) => <PageCard id="chat" {...card} /> },
  {
    id: "posts",
    label: "Posts",
    defaultSize: { w: 3, h: 3 },
    minSize: { w: 2, h: 2 },
    pinnable: true,
    settings: [
      { key: "info", type: "switch", label: "Run, results and notes tabs", default: true },
      { key: "dropped", type: "switch", label: "Dropped tab", default: true },
    ],
    render: (card) => <PageCard id="posts" {...card} fallback={<PostsCard {...card} />} />,
  },
  { id: "replies", label: "Replies waiting", defaultSize: { w: 1, h: 1 }, startHidden: true, pinnable: true, settings: [SITE, items("Replies at most")], render: (card) => <RepliesCard {...card} /> },
  {
    id: "results",
    label: "Results",
    defaultSize: { w: 2, h: 2 },
    startHidden: true,
    pinnable: true,
    settings: [SITE, { key: "tables", type: "switch", label: "Compare by kind", default: true, when: isFull }, items("Posts at most", (size) => !isFull(size))],
    render: (card) => <ResultsCard {...card} />,
  },
  {
    id: "weeks",
    label: "Results over time",
    defaultSize: { w: 2, h: 1 },
    startHidden: true,
    pinnable: true,
    settings: [
      SITE,
      {
        key: "metric",
        type: "choice",
        label: "Count",
        options: [
          { id: "views", label: "Views" },
          { id: "likes", label: "Likes" },
          { id: "comments", label: "Comments" },
        ],
        default: "views",
      },
      ...WEEK_FIELDS,
      items("Posts at most", ({ w, h }) => w > 1 || h > 1),
    ],
    render: (card) => <WeeksCard {...card} />,
  },
  { id: "priorities", label: "Priorities", defaultSize: { w: 1, h: 2 }, startHidden: true, pinnable: true, render: (card) => <PrioritiesCard {...card} /> },
  {
    id: "lessons",
    label: "Lessons",
    defaultSize: { w: 1, h: 2 },
    startHidden: true,
    pinnable: true,
    settings: [SITE, { key: "rules", type: "switch", label: "Your rules", default: true }],
    render: (card) => <LessonsCard {...card} />,
  },
  { id: "last-run", label: "Last run", defaultSize: { w: 1, h: 2 }, startHidden: true, pinnable: true, settings: [SITE], render: (card) => <LastRunCard {...card} /> },
];

export default SIGNAL_CARDS;
