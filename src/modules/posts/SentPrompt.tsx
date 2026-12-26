import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useStored } from "@/modules/jobs/stored";
import { firstLine, PLATFORM_LABEL, type Post } from "./model";

export function SentPrompt({ post, onPosted, onNotYet, onAgain }: { post: Post; onPosted: (url: string) => Promise<boolean>; onNotYet: () => void; onAgain: () => void }) {
  const id = useId();
  const [url, setUrl] = useStored(`luma-posts-url:${post.path}`, "");
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    const link = url.trim();
    if (link && !/^https?:\/\//i.test(link)) return setError(true);
    setError(false);
    setSaving(true);
    if (await onPosted(link)) setUrl(null);
    setSaving(false);
  };
  return (
    <form
      aria-labelledby={`${id}-title`}
      className="glass-card space-y-3 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="min-w-0">
        <h2 id={`${id}-title`} className="text-sm font-semibold">
          Did you post it on {PLATFORM_LABEL[post.platform]}?
        </h2>
        <p className="truncate text-xs text-muted-foreground">{firstLine(post.text, 140)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Link to the post"
          aria-invalid={error || undefined}
          placeholder="Paste its link (optional)"
          value={url}
          maxLength={500}
          onChange={(e) => setUrl(e.target.value)}
          className="h-9 min-w-48 flex-1"
        />
        <Button type="submit" size="sm" disabled={saving}>
          Yes, posted
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={saving} onClick={onAgain}>
          Open it again
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={onNotYet}>
          Not yet
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          The link has to start with http:// or https://.
        </p>
      )}
    </form>
  );
}
