import type { CardDef } from "@/components/cards/card";
import { cardPins } from "@/lib/cards/cardPins";
import { TopicCard } from "./TopicCard";

const PREFIX = "topic:";

export const topicDef = (code: string, onOpen?: () => void): CardDef => ({
  id: `${PREFIX}${code}`,
  label: code,
  defaultSize: { w: 1, h: 1 },
  pinnable: true,
  settings: [
    { key: "due", type: "switch", label: "Questions to review", default: true },
    { key: "exams", type: "switch", label: "Exams", default: true, when: ({ w, h }) => w * h > 1 },
    { key: "list", type: "switch", label: "Subtopics", default: true },
    { key: "items", type: "number", label: "Most subtopics", min: 1, max: 30, default: 30 },
  ],
  onOpen,
  render: (props) => <TopicCard {...props} code={code} pinned={!onOpen} />,
});

export const pinnedTopics = (): CardDef[] =>
  cardPins
    .getState()
    .filter((p) => p.page === "observatory" && p.id.startsWith(PREFIX))
    .map((p) => topicDef(p.id.slice(PREFIX.length)));
