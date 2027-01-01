import { LazyList } from "@/components/ui/lazy-list";
import { formatWhen } from "@/modules/jobs/noteBody";
import { SectionTitle } from "@/modules/jobs/shared";
import { firstLine, PLATFORM_LABEL, type Post } from "./model";
import { ResultFields, type PostActions } from "./PostCard";

export function AddResults({ posts, onSave }: { posts: Post[]; onSave: PostActions["results"] }) {
  return (
    <section className="shrink-0 space-y-2 rounded-lg border border-border/50 bg-background/20 p-4">
      <SectionTitle>Add results · {posts.length}</SectionTitle>
      <LazyList
        className="max-h-32"
        rows={posts.map((p) => (
          <li key={p.path} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-1.5">
            <div className="min-w-0 flex-1 basis-56">
              <p className="truncate text-sm font-medium">{firstLine(p.text, 140)}</p>
              <p className="text-xs text-muted-foreground">
                {PLATFORM_LABEL[p.platform]}
                {p.posted_at && `, ${formatWhen(p.posted_at)}`}
              </p>
            </div>
            <ResultFields post={p} onSave={onSave} />
          </li>
        ))}
      />
    </section>
  );
}
