import { ExternalLink, MessageCircleQuestion } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { formatWhen } from "@/modules/jobs/noteBody";
import { openLink } from "@/modules/jobs/ui";
import type { Comment } from "./comments";
import { PostText } from "./CardDetails";

const one = { views: "view", likes: "like", replies: "reply" } as const;

export function CommentCard({ comment, onAsk }: { comment: Comment; onAsk: () => void }) {
  const numbers = (["views", "likes", "replies"] as const).filter((k) => comment[k] !== null).map((k) => `${comment[k]!.toLocaleString("en-US")} ${comment[k] === 1 ? one[k] : k}`);
  return (
    <li className="space-y-3 rounded-lg border border-border/50 bg-background/20 p-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span>{formatWhen(comment.at)}</span>
        {comment.to && <span className="min-w-0 max-w-64 truncate">to {comment.to}</span>}
      </div>
      <PostText text={comment.text} />
      <div className="flex min-h-8 items-center justify-between gap-2">
        <span className="text-xs tabular-nums text-muted-foreground">{numbers.join(", ")}</span>
        <div className="flex items-center gap-1.5">
          <IconButton icon={MessageCircleQuestion} label="Ask about this comment" variant="ghost" onClick={onAsk} />
          {comment.url && <IconButton icon={ExternalLink} label="Open the comment" variant="ghost" onClick={() => openLink(comment.url)} />}
        </div>
      </div>
    </li>
  );
}
